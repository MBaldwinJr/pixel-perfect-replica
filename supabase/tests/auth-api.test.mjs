import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

// Dedicated, ephemeral GitHub runner only. No .env or remote credentials loaded.
assert.equal(process.env.PGHOST, "127.0.0.1");
assert.equal(process.env.PGDATABASE, "peixoto_auth_test");
assert.ok(process.env.PGPASSWORD && process.env.AUTH_TEST_JWT_SECRET?.length >= 32);
const secret = process.env.AUTH_TEST_JWT_SECRET;
const origin = "http://127.0.0.1:54321";
const db = postgres({
  host: "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5432),
  database: "peixoto_auth_test",
  user: "postgres",
  password: process.env.PGPASSWORD,
  ssl: false,
  max: 1,
});
function jwt(role) {
  const encode = (object) => Buffer.from(JSON.stringify(object)).toString("base64url");
  const input =
    encode({ alg: "HS256", typ: "JWT" }) +
    "." +
    encode({
      role,
      iss: "supabase",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
  return input + "." + createHmac("sha256", secret).update(input).digest("base64url");
}
function client(role = "anon") {
  return createClient(origin, jwt(role), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, origin, "Refusing a non-test API URL.");
        if (url.pathname.startsWith("/auth/v1/")) {
          url.port = "9999";
          url.pathname = url.pathname.slice("/auth/v1".length);
        } else if (url.pathname.startsWith("/rest/v1/")) {
          url.port = "3000";
          url.pathname = url.pathname.slice("/rest/v1".length);
        } else {
          throw new Error("Unexpected local API path.");
        }
        return fetch(url, { ...init, redirect: "error" });
      },
    },
  });
}
function ok(result, label) {
  assert.equal(result.error, null, label + ": unexpected error " + (result.error?.code ?? ""));
  return result.data;
}
function pass(label) {
  console.log("PASS actual API: " + label);
}
const service = client("service_role");
const email = (name) => name + "-" + randomUUID() + "@example.test";
const password = "Only-Fictional-Runner-2026!";
const newPassword = "Only-Fictional-Recovery-2026!";
const tenant = "a0000000-0000-4000-8000-000000000001";
const otherTenant = randomUUID();
const rpcArgs = (company, user, active) => ({
  _company_id: company,
  _user_id: user,
  _active: active,
});
const provision = (company, actor, roles) => ({
  peixoto_provisioning: { company_id: company, actor_id: actor, roles },
});
async function createUser(mail, metadata) {
  return service.auth.admin.createUser({
    email: mail,
    password,
    email_confirm: true,
    user_metadata: { full_name: "Fictional test account" },
    ...(metadata ? { app_metadata: metadata } : {}),
  });
}
async function signIn(mail, pwd = password) {
  const c = client();
  ok(await c.auth.signInWithPassword({ email: mail, password: pwd }), "sign in");
  return c;
}
async function companyIds(c) {
  return ok(await c.from("companies").select("id"), "company list")
    .map((x) => x.id)
    .sort();
}
async function counts() {
  const [row] = await db`select
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from auth.identities) as identities,
    (select count(*)::int from public.profiles) as profiles,
    (select count(*)::int from public.user_roles) as roles,
    (select count(*)::int from public.audit_logs) as audits`;
  return row;
}

try {
  const adminMail = email("tenant-admin");
  const otherMail = email("other-admin");
  const adminId = ok(await createUser(adminMail), "bootstrap admin").user.id;
  const otherId = ok(await createUser(otherMail), "bootstrap other admin").user.id;
  await db`insert into public.companies(id,legal_name,cnpj,tax_regime,state)
    values (${otherTenant},'Fictional P0 second tenant','98989898989898','lucro_real','RS')`;
  await db`insert into public.user_roles(company_id,user_id,role)
    values (${tenant},${adminId},'admin'),(${otherTenant},${otherId},'admin')`;
  const admin = await signIn(adminMail);
  const other = await signIn(otherMail);
  assert.deepEqual(await companyIds(admin), [tenant]);
  assert.deepEqual(await companyIds(other), [otherTenant]);
  pass("real Auth login and tenant isolation via PostgREST");

  assert.equal(
    ok(await admin.rpc("can_provision_company_member_v2", { _company_id: tenant }), "v2 readiness"),
    true,
  );
  assert.equal(
    ok(
      await other.rpc("can_provision_company_member_v2", { _company_id: tenant }),
      "cross-tenant readiness",
    ),
    false,
  );
  pass("versioned readiness authorizes only the active same-tenant admin");

  const memberMail = email("tenant-member");
  const memberId = ok(
    await createUser(memberMail, provision(tenant, adminId, ["fiscal", "compras"])),
    "atomic admin creation",
  ).user.id;
  const roles = ok(
    await admin.from("user_roles").select("role,active").eq("user_id", memberId),
    "read new roles",
  );
  assert.deepEqual(roles.map((r) => r.role).sort(), ["compras", "fiscal"]);
  assert.ok(roles.every((r) => r.active));
  const [{ count: auditCount }] = await db`select count(*)::int as count from public.audit_logs
     where action='provision_user' and user_id=${adminId} and entity_id=${memberId}`;
  assert.equal(auditCount, 1);
  const [{ full_name: name }] =
    await db`select full_name from public.profiles where id=${memberId}`;
  assert.equal(name, "Fictional test account");
  pass("Admin API creates profile, both roles and exactly one audit event");

  const before = await counts();
  assert.ok((await createUser(email("denied"), provision(tenant, otherId, ["admin"]))).error);
  assert.deepEqual(await counts(), before);
  pass("unauthorized actor rolls back Auth user, identity, profile, roles and audit");

  assert.ok(
    (await createUser(email("duplicate-role"), provision(tenant, adminId, ["admin", "admin"])))
      .error,
  );
  assert.deepEqual(await counts(), before);
  pass("malformed role request rolls back all records");

  assert.ok((await createUser(memberMail, provision(tenant, adminId, ["admin"]))).error);
  assert.deepEqual(await counts(), before);
  pass("duplicate email cannot create or promote a user");

  const member = await signIn(memberMail);
  assert.deepEqual(await companyIds(member), [tenant]);
  assert.equal(
    ok(
      await member.rpc("can_provision_company_member_v2", { _company_id: tenant }),
      "member readiness",
    ),
    false,
  );
  assert.ok(
    (await member.auth.admin.createUser({ email: email("member-denied"), password })).error,
  );
  assert.ok(
    (await member.from("user_roles").update({ role: "admin" }).eq("user_id", memberId)).error,
  );
  assert.ok((await member.rpc("set_company_member_active", rpcArgs(tenant, adminId, false))).error);
  pass("non-admin cannot create users, mutate roles directly or suspend an admin");

  // Signups can set user_metadata, never privileged app_metadata.
  const signup = client();
  const signupEmail = email("public-signup");
  const signedUp = ok(
    await signup.auth.signUp({
      email: signupEmail,
      password,
      options: { data: provision(tenant, adminId, ["admin"]) },
    }),
    "public signup",
  ).user.id;
  assert.deepEqual(await companyIds(signup), []);
  const signupRoles = await db`select role from public.user_roles where user_id=${signedUp}`;
  assert.equal(signupRoles.length, 0);
  ok(
    await signup.auth.updateUser({ data: provision(tenant, adminId, ["admin"]) }),
    "user metadata update",
  );
  assert.deepEqual(await companyIds(signup), []);
  ok(
    await service.auth.admin.updateUserById(signedUp, {
      app_metadata: provision(tenant, adminId, ["admin"]),
    }),
    "existing app metadata update",
  );
  assert.deepEqual(await companyIds(signup), []);
  assert.equal((await db`select role from public.user_roles where user_id=${signedUp}`).length, 0);
  pass("public signup and later metadata updates never create memberships");

  ok(await admin.rpc("set_company_member_active", rpcArgs(tenant, memberId, false)), "suspension");
  assert.deepEqual(await companyIds(member), []);
  ok(
    await admin.rpc("replace_company_member_roles", {
      _company_id: tenant,
      _user_id: memberId,
      _expected_roles: ["fiscal", "compras"],
      _roles: ["financeiro"],
    }),
    "replace suspended roles",
  );
  assert.deepEqual(await companyIds(member), []);
  ok(await admin.rpc("set_company_member_active", rpcArgs(tenant, memberId, true)), "reactivation");
  assert.deepEqual(await companyIds(member), [tenant]);
  pass(
    "existing real JWT loses tenant access on suspension and regains only on explicit reactivation",
  );

  assert.ok(
    (
      await admin.rpc("replace_company_member_roles", {
        _company_id: tenant,
        _user_id: adminId,
        _expected_roles: ["admin"],
        _roles: ["fiscal"],
      })
    ).error,
  );
  assert.equal(
    ok(await admin.rpc("can_provision_company_member_v2", { _company_id: tenant }), "last admin"),
    true,
  );
  pass("last administrator cannot be demoted");

  // generateLink tests actual recovery without sending emails or using SMTP.
  const link = ok(
    await service.auth.admin.generateLink({ type: "recovery", email: memberMail }),
    "recovery generation",
  );
  const recovery = client();
  ok(
    await recovery.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "recovery" }),
    "recovery verification",
  );
  ok(await recovery.auth.updateUser({ password: newPassword }), "recovery password update");
  assert.ok((await client().auth.signInWithPassword({ email: memberMail, password })).error);
  const recovered = await signIn(memberMail, newPassword);
  assert.deepEqual(await companyIds(recovered), [tenant]);
  pass("actual recovery link, password update and new login preserve assigned tenant");
  console.log("AUTH API INTEGRATION PASSED");
} finally {
  await db.end();
}
