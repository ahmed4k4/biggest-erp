-- =============================================================================
-- scripts/supabase-shims.sql — the platform objects a vanilla Postgres lacks.
--
-- ## Why this file exists
--
-- The migrations are written for **Supabase + Cloudflare**, not for a bare Postgres.
-- Three of the objects they use are supplied by the platform, not by this repository:
--
--   * `authenticated`, `anon`, `service_role` — Supabase's client roles. The RLS
--     policies are written `TO authenticated`, and a `CREATE POLICY … TO <role>`
--     **requires the role to exist first**. `0006_roles.sql` creates them, but
--     `0005_rls.sql` runs *before* it — so on a bare Postgres `db:migrate` dies at
--     0005 with `role "authenticated" does not exist` and never reaches 0006.
--   * `app_device_branch()` — a helper the platform provides; `0014` builds its
--     device-scope policies on it. No migration creates it, so bare Postgres fails
--     at 0014 with `function app_device_branch() does not exist`.
--   * `service_role` — used by `withSystem`'s intent; Supabase gives it BYPASSRLS.
--
-- `auth.jwt()`, `auth.uid()`, `current_app_metadata()` and `grant_app_role()` are NOT
-- here on purpose: the repository creates them itself (`0003_auth_shim.sql`,
-- `0005_rls.sql`, `0006_roles.sql`). Duplicating them would be a second source of
-- truth for the RLS contract, which is the one thing that must not drift.
--
-- ## Why it runs BEFORE the migrations
--
-- The two failures above are ordering failures, not content failures. Every statement
-- below is therefore idempotent (`IF NOT EXISTS` / `CREATE OR REPLACE`), so it is safe
-- to run on a fresh database, on an already-migrated one, and on a real Supabase
-- project (where the objects already exist and the file becomes a no-op).
--
-- Applied by CI and by `scripts/e2e-full-loop.mjs`, in the same place:
--
--     createdb  →  supabase-shims.sql  →  db:migrate  →  db:seed  →  tests
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The `auth` schema.
--
-- 0003 creates it on a bare Postgres, but this file must run *before* 0003 to fix the
-- role ordering (0005 needs the roles). Creating it here is idempotent and means the
-- shim does not depend on a migration having run.
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS auth;

-- -----------------------------------------------------------------------------
-- 2. Supabase's client roles.
--
-- These mirror what Supabase creates for every project. `NOLOGIN` because nothing
-- connects *as* them: the API connects as a service account and does
-- `SET LOCAL ROLE authenticated` per transaction, which is what the API suite and
-- the Worker do. `NOBYPASSRLS` is the point — a role that can skip RLS would make
-- every policy decorative.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  -- Supabase's service role: BYPASSRLS is its defining property, which is exactly
  -- why the API must never connect as it (docs/DEPLOYMENT.md § 1.4).
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. `app_device_branch()` — the branch a *device* token belongs to.
--
-- `0014_device_sync_policies.sql` uses it to answer "may this device write a row for
-- this branch?" without the `current_branch_ids()` array, because a device token's
-- scope is a single id. It reads `app_metadata.branch_id`, which `Claims` carries on
-- a device token and omits on a user token (see `services/api/src/db/client.ts`).
--
-- It reads the GUC **directly** rather than calling `auth.jwt()`: this file runs
-- before 0003, so `auth.jwt()` does not exist yet. The expression is the same one
-- 0003's `auth.jwt()` returns, so the two cannot disagree.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_device_branch()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public, auth
AS $$
  SELECT nullif(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
      -> 'app_metadata' ->> 'branch_id',
    ''
  )::uuid
$$;

-- -----------------------------------------------------------------------------
-- 4. Privileges the platform normally grants.
--
-- A bare Postgres has no reason to let `authenticated` read `public`, so these are
-- the schemas' reachability grants. Additive and repeatable, so safe at any point.
--
-- The per-function grants stay in `grant_app_role()` (`0006`), which is the one
-- place that knows the full list of helpers.
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role;

-- -----------------------------------------------------------------------------
-- 5. Report what was done, so a CI log shows the shims ran.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_prereq int;
  v_fn     text;
BEGIN
  SELECT count(*) INTO v_prereq FROM pg_roles
   WHERE rolname IN ('authenticated', 'anon', 'service_role');
  SELECT p.proname INTO v_fn FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'app_device_branch';
  RAISE NOTICE 'supabase shims: %/3 client roles present, app_device_branch=%',
    v_prereq, coalesce(v_fn, 'MISSING');
END;
$$;

-- =============================================================================
-- Notes on objects deliberately NOT in this file
--
--   auth.jwt()            created by 0003_auth_shim.sql (and guarded in 0005)
--   auth.uid()            created by 0003_auth_shim.sql
--   current_app_metadata()  created by 0005_rls.sql
--   grant_app_role()      created by 0006_roles.sql
--
-- A shim that pre-created those would win the `CREATE OR REPLACE` in the migration
-- and become the definition of the RLS contract — silently, and only on CI. The
-- boundary must be defined by the repository, not by the test harness.
-- =============================================================================
