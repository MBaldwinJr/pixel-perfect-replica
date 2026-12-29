import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postgres from "postgres";

// Production and linked projects are never accepted. The bootstrap additionally
// refuses any database with a pre-existing Auth schema.
if (
  process.env.PGHOST !== "127.0.0.1" ||
  process.env.PGDATABASE !== "peixoto_p0_test" ||
  !process.env.PGUSER ||
  !process.env.PGPASSWORD
) {
  throw new Error("Refusing to run outside the disposable localhost test database.");
}
const connection = {
  host: "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5432),
  database: "peixoto_p0_test",
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  ssl: false,
  max: 1,
  connect_timeout: 10,
  onnotice: (notice) => console.log(notice.message),
};
const root = new URL("../../", import.meta.url);
const sql = postgres(connection);
const peer = postgres(connection);
const read = (path) => readFile(new URL(path, root), "utf8");
const company = "c0000000-0000-4000-8000-000000000001";
const adminA = "20000000-0000-4000-8000-000000000001";
const adminB = "20000000-0000-4000-8000-000000000002";
const actorClaims = (sub) => JSON.stringify({ sub, role: "authenticated" });

try {
  const [status] =
    await sql`select exists(select 1 from pg_namespace where nspname='auth') as initialized`;
  assert.equal(status.initialized, false, "Refusing database with an existing Auth schema.");
  await sql.unsafe(await read("supabase/tests/bootstrap_test_db.sql")).simple();
  const migrations = (await readdir(new URL("drizzle/migrations/", root)))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const migration of migrations) {
    const text = await read(`drizzle/migrations/${migration}`);
    await sql.begin((tx) => tx.unsafe(text).simple());
    console.log(`OK migration ${migration}`);
  }
  for (const suite of ["rls_isolation.sql", "p0_membership.sql", "fiscal_foundation.sql"]) {
    await sql.unsafe(await read(`supabase/tests/${suite}`)).simple();
    console.log(`OK suite ${suite}`);
  }

  // Two actual database sessions: B begins while A's suspension is uncommitted.
  // B must wait for the tenant lock and re-check privileges after A commits.
  await sql.begin(async (tx) => {
    await tx`insert into public.companies(id,legal_name,cnpj,tax_regime,state) values (${company},'Concurrency test','33333333333333','lucro_real','RS')`;
    await tx`insert into auth.users(id,email) values (${adminA},'concurrency-a@test.local'), (${adminB},'concurrency-b@test.local')`;
    await tx`insert into public.user_roles(company_id,user_id,role) values (${company},${adminA},'admin'), (${company},${adminB},'admin')`;
  });

  let releaseFirst;
  let firstLocked;
  const waitForFirst = new Promise((resolve) => (firstLocked = resolve));
  const release = new Promise((resolve) => (releaseFirst = resolve));
  const first = sql.begin(async (tx) => {
    await tx`set local role authenticated`;
    await tx`select set_config('request.jwt.claims', ${actorClaims(adminA)}, true)`;
    await tx`select public.set_company_member_active(${company},${adminB},false)`;
    firstLocked();
    await release;
  });
  // Fail promptly if first transaction errors before acquiring its lock.
  await Promise.race([waitForFirst, first]);
  let second;
  try {
    second = peer.begin(async (tx) => {
      await tx`set local role authenticated`;
      await tx`select set_config('request.jwt.claims', ${actorClaims(adminB)}, true)`;
      await tx`set local statement_timeout = '10s'`;
      await tx`select public.set_company_member_active(${company},${adminA},false)`;
    });
    // Attach immediately: no unhandled rejection while observing lock state.
    second.catch(() => {});
    const observer = postgres(connection);
    try {
      const deadline = Date.now() + 5000;
      let waiting = false;
      while (Date.now() < deadline) {
        const [row] =
          await observer`select exists(select 1 from pg_locks where locktype='advisory' and not granted) as waiting`;
        if (row.waiting) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.ok(waiting, "Second administrator must wait for the tenant lock.");
    } finally {
      await observer.end();
    }
  } finally {
    releaseFirst();
    await first;
  }
  await assert.rejects(second, (error) => error.code === "42501");
  const rows =
    await sql`select user_id,active from public.user_roles where company_id=${company} order by user_id`;
  assert.deepEqual(Array.from(rows), [
    { user_id: adminA, active: true },
    { user_id: adminB, active: false },
  ]);
  console.log(
    "PASS concurrent suspension serialized; revoked administrator denied; one admin remains",
  );
} finally {
  await Promise.all([sql.end(), peer.end()]);
}
