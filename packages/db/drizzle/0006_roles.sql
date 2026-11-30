-- =============================================================================
-- 0004_roles.sql — the application role the RLS policies apply to.
--
-- Postgres superusers (and roles with BYPASSRLS) ignore RLS entirely. The tests
-- in supabase/tests/ therefore connect as `app_role`, a least-privilege role
-- that owns nothing and only holds table privileges. This mirrors Supabase,
-- where clients connect as `authenticated` / `anon`, never as the owner.
--
-- `grant_app_role()` is idempotent and is the single place to grant privileges
-- when a Phase-3 table is added. It is called at the end of this migration and
-- again after the seed, so later tables pick up the grant without a new
-- migration.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    CREATE ROLE app_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END;
$$;

-- Supabase's two client roles, mirrored so policies written `TO authenticated`
-- behave the same way here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  GRANT authenticated TO app_role;
  GRANT anon TO app_role;
END;
$$;

CREATE OR REPLACE FUNCTION grant_app_role()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  GRANT USAGE ON SCHEMA public TO app_role;
  GRANT USAGE ON SCHEMA auth  TO app_role;
  GRANT EXECUTE ON FUNCTION current_app_metadata(), current_company_id(),
        current_user_id(), current_role_code(), is_owner(), is_super_admin(),
        is_sys_admin(), is_device(), current_branch_ids(), can_see_company(uuid),
        can_see_branch(uuid, uuid), app_has_role(text) TO app_role;
  GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO app_role;
  GRANT USAGE ON SCHEMA auth TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid() TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION current_app_metadata(), current_company_id(),
        current_user_id(), current_role_code(), is_owner(), is_super_admin(),
        is_sys_admin(), is_device(), current_branch_ids(), can_see_company(uuid),
        can_see_branch(uuid, uuid), app_has_role(text) TO authenticated, anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_role;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_role;

  -- `authenticated` / `anon` are the roles policies are written `TO`, and the
  -- tests SET ROLE to them directly, so they need the table privileges
  -- themselves (a SET ROLE does not keep the previous role's grants).
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, anon;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, anon;

  -- Future tables created by the owner inherit the same grant.
  EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public
             GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_role, authenticated, anon';
END;
$$;

SELECT grant_app_role();
