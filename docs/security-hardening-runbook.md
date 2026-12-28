# Security hardening runbook

## Migration order

Apply these SQL migrations to a **staging/test Supabase project first**, in order:

1. `drizzle/migrations/0003_security_hardening_and_suspension_guard.sql`
2. `drizzle/migrations/0005_security_search_path_and_profile_admin.sql`
3. `drizzle/migrations/0006_atomic_membership_and_provisioning.sql`
4. `drizzle/migrations/0007_gotrue_deferred_provisioning.sql`

Take a database backup before applying to production. These migrations change authorization helpers, RLS policies, membership state, administrator-protection triggers and profile visibility for authorized user management. They have **not** been applied to any hosted database by this repository change.

## Bootstrap the first administrator

Public self-registration is disabled in the application and the database signup trigger no longer grants a role automatically. The first administrator must be provisioned through a trusted database session after the account has been created and its profile exists.

Replace the email placeholder with the exact email of the person authorized by company management. Review the selected row before running the insert.

```sql
select id, email, active
from public.profiles
where lower(email) = lower('ADMIN_EMAIL_HERE');

-- Run only after confirming that the returned account is the intended administrator.
insert into public.user_roles (company_id, user_id, role)
select
  'a0000000-0000-4000-8000-000000000001'::uuid,
  p.id,
  'admin'::public.app_role
from public.profiles p
where lower(p.email) = lower('ADMIN_EMAIL_HERE')
  and p.active = true
  and not exists (
    select 1
    from public.user_roles ur
    where ur.company_id = 'a0000000-0000-4000-8000-000000000001'::uuid
      and ur.role = 'admin'
      and ur.active = true
  );
```

Verify the result:

```sql
select ur.company_id, p.email, ur.role, ur.active, p.active as account_active
from public.user_roles ur
join public.profiles p on p.id = ur.user_id
where ur.company_id = 'a0000000-0000-4000-8000-000000000001'::uuid
  and ur.role = 'admin';
```

Do not run the insert for an unverified email or when an active administrator already exists.

## Validation checklist

- Run the SQL suites in CI against a fresh local PostgreSQL 16 service using `node supabase/tests/run-disposable-db.mjs`. The bootstrap emulates the Supabase Auth database schema; never run this bootstrap on a hosted project. The separate `auth-api` job starts pinned Auth and PostgREST containers, with synthetic data and an ephemeral signing key.
- Run `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `node scripts/check-drizzle-tooling.mjs`, `npm audit --audit-level=moderate` and `npm audit --omit=dev --audit-level=low`.
- Confirm that a public signup creates no company role.
- Confirm that an administrator can create a user and assign only the intended company roles.
- Confirm that an active administrator can view an inactive colleague's profile to reactivate it, while the inactive account cannot read colleagues' profiles.
- Confirm that deactivating a company membership removes access to that company without suspending the same person in other companies.
- Confirm that removing/demoting/deactivating the last active administrator is rejected.
- Confirm that audit records are created for membership changes.
- Review existing `user_roles` before production rollout. The migration does not retroactively determine whether any existing administrator was originally created through the old public-signup bootstrap behavior.

## Environment file

The root `.env` must stay committed. It holds only public client settings (backend URL, publishable key, project id), which are shipped to every browser anyway, and the app build reads them from committed code. Removing it from version control blanks the app with "Missing Supabase environment variable(s)". Private keys (service role, database password, API secrets) never go in `.env`; they live in server secrets.

## P0 release gate

The new membership RPCs serialize writes by company, reject stale edits and direct client writes, preserve membership suspension and protect the last active administrator. Branch-scoped or inconsistent role assignments must be reviewed manually before role replacement. User provisioning now passes trusted server-only app metadata to the Auth Admin API; the Auth INSERT trigger creates the profile immediately and the deferred INSERT constraint trigger reads the final trusted app metadata at commit, within the same database transaction. GoTrue creates the initial user row before writing Admin API app metadata; 0007 corrects the ordering and requires the versioned v2 preflight RPC. Metadata updates to already-created users cannot grant roles. Ordinary signup and user-controlled metadata confer no roles.

Before any merge or production deployment:

1. Verify the actual hosted migration history and take a tested restorable backup; do not assume migrations 0003 or 0005 were applied. Inventory current administrators, suspended profiles, branch-scoped roles and mixed active/inactive memberships. Verify the intended first administrator.
2. On a separate Supabase staging project, apply migrations in journal order. The dedicated GitHub Actions integration job runs the real Supabase Auth and PostgREST services against a fresh PostgreSQL database (no hosted Supabase or Lovable credentials). It verifies the Admin API ordering, correct-tenant creation, cross-tenant rejection, duplicate email, rollback, signup without roles, password recovery and tenant access. The separate SQL-only suite does not emulate the HTTP API. A hosted project still requires verification of SMTP/invitation settings, Auth service version, browser UI, and actual migration history.
3. Run the tenant isolation and concurrent administrator-suspension scenarios. Verify the UI with two companies and users with different roles; test explicit role selection, suspension/reactivation, auditing, and setup confirmation.
4. Confirm all three CI jobs pass, review any dependency advisories below the blocking severity, and require approval and successful status checks on `main`. Branch protection is a repository setting, not changed by this PR.
5. Prepare an approved release window with application and database versions coordinated. Do not roll back by dropping data or blindly reversing authorization grants. If the migration fails, stop rollout, keep the previous application available where compatible, and use a reviewed corrective migration or tested backup restoration.

No hosted project, migration, deployment, branch protection setting, or Lovable editor action is authorized by the P0 implementation itself.

## Browser and SMTP validation (isolated CI)

The real-services job also builds the app for a local Node server, launches Chromium with an explicit loopback-origin allowlist (only local application, Auth and REST origins are allowed), verifies the public bundle has no service signing credential, and exercises synthetic users in two companies through the actual UI. Playwright is pinned and installed into a temporary runner directory instead of changing runtime dependencies. The Mailpit SMTP listener is local-only and has no configured relay: it captures recovery and invitation mail without contacting real recipients. Recovery is exercised through the actual UI; the invitation is tested at the Auth API level, because the current app uses provisional passwords rather than an invitation UI. Successful runs upload synthetic desktop/mobile screenshots for review. Hosted provider DNS, SMTP credentials, delivery and migration history remain separate release gates.

## Dependency and Zod compatibility review

- The residual audit findings were development-tool dependencies: legacy `esbuild` under `@esbuild-kit/core-utils`, and `minimatch` under TypeScript ESLint.
- Keep Drizzle Kit at 0.31.11 and override only the legacy loader's esbuild to 0.25.12, instead of the incompatible downgrade proposed by `npm audit fix --force`. A CI smoke check validates existing migration metadata and generates SQL for a temporary synthetic TypeScript schema, without connecting to any database.
- Pin TypeScript ESLint 8.77.0, an already published release that resolves a patched minimatch. Both npm and Bun lockfiles are maintained; the release-age guard is unchanged.
- Zod 4.6.7 stays pinned. Login, user creation and suspension use shared pure schemas. Regression tests verify normalization, password boundaries, strict booleans and UUIDs, role enumeration/deduplication and rejection or stripping of input that cannot be trusted for authorization. Database permission checks remain mandatory.
- The local npm audit on 28 December 2026 found zero vulnerabilities at all severities, including development dependencies. CI now blocks moderate-or-higher findings and any runtime findings. Future advisories must be assessed against the lockfile before a release.
- This closes the dependency-review gate, not the hosted-environment gate. The hosted migration history, real SMTP provider, administrators and backup/restore readiness must still be verified separately.
