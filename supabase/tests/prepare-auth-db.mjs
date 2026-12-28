import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import postgres from "postgres";

// Dedicated runner database only; never point this at a linked or hosted project.
assert.equal(process.env.PGHOST, "127.0.0.1");
assert.equal(process.env.PGDATABASE, "peixoto_auth_test");
assert.ok(process.env.PGPASSWORD);
const db = postgres({
  host: "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5432),
  database: "peixoto_auth_test",
  user: "postgres",
  password: process.env.PGPASSWORD,
  ssl: false,
  max: 1,
});
const root = new URL("../../", import.meta.url);

try {
  if (process.argv[2] === "init") {
    const [status] = await db`select to_regnamespace('auth') is not null as initialized`;
    assert.equal(status.initialized, false, "A fresh database is required.");
    // Auth itself creates its tables, helper functions and migration history.
    await db
      .unsafe(
        `
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create role authenticator login noinherit password 'ci-only-local-test';
      grant anon, authenticated, service_role to authenticator;
      create role supabase_auth_admin login noinherit password 'ci-only-local-test';
      create schema auth authorization supabase_auth_admin;
      alter role supabase_auth_admin set search_path = auth, public;
      grant usage on schema public to supabase_auth_admin;
      grant usage on schema auth to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    `,
      )
      .simple();
  } else if (process.argv[2] === "migrate") {
    const [status] = await db`select to_regclass('auth.users') is not null as auth_ready,
      to_regclass('auth.schema_migrations') is not null as auth_history,
      to_regclass('public.companies') is not null as app_initialized`;
    assert.ok(status.auth_ready && status.auth_history && !status.app_initialized);
    const migrations = (await readdir(new URL("drizzle/migrations/", root)))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const migration of migrations) {
      const text = await readFile(new URL("drizzle/migrations/" + migration, root), "utf8");
      await db.begin((tx) => tx.unsafe(text).simple());
      console.log("OK actual Auth schema migration " + migration);
    }
    // The Auth service creates auth.uid() as its schema owner; PostgREST's
    // authenticated role needs schema usage and function execution, not table access.
    await db
      .unsafe(
        `
      grant usage on schema auth to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;
    `,
      )
      .simple();
  } else {
    throw new Error("Expected init or migrate.");
  }
} finally {
  await db.end();
}
