-- =============================================================================
-- 0003_rls.sql — Row Level Security for every table. Default DENY (D-25).
--
-- Identity comes from `auth.jwt() -> app_metadata`:
--   company_id  uuid      the tenant
--   user_id     uuid      the actor
--   role        text      one of the role_code enum values
--   branch_ids  uuid[]    the branches a branch-scoped user may touch
--   is_owner    boolean   owner bypass within the company
--
-- Scopes (Phase 2 §5.D):
--   owner            full access inside their company
--   SYS_SUPER_ADMIN  cross-company (sees every tenant)
--   SYS_ADMIN        company scope, every row of their company
--   BRANCH_MANAGER / CASHIER / WAREHOUSE_KEEPER / ACCOUNTANT
--                    company scope for catalogue, branch scope for branch data
--   DEVICE           catalogue read + INSERT to sync_outbox / change_log only;
--                    no read on users, grants or audit
--   anon             nothing at all
--
-- `variant_code_links` accepts INSERT only; UPDATE/DELETE are refused for every
-- role by trg_variant_code_links_append_only (0001) and by having no policy.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- auth shim — created only when absent, so a real Supabase project's GoTrue
-- implementation of auth.jwt() is never overwritten.
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS auth;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'jwt'
  ) THEN
    EXECUTE $f$
      CREATE FUNCTION auth.jwt() RETURNS jsonb
      LANGUAGE sql STABLE AS $body$
        SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
      $body$;
    $f$;
  END IF;
END;
$$;

-- The client roles must exist before a policy can be written `TO authenticated`.
-- On Supabase they are managed by GoTrue; here 0006 creates them, but the policies
-- are declared here, so create them first (idempotent — 0006 repeats the check).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- Identity helpers. One place to read the JWT, so a policy never repeats a path.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_app_metadata()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT coalesce(auth.jwt() -> 'app_metadata', '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION current_company_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT nullif(current_app_metadata() ->> 'company_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION current_user_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT nullif(current_app_metadata() ->> 'user_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION current_role_code()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  -- Tokens carry `roles` (a person may hold several); older/device tokens carry
  -- `role` (a single value). Accept both, preferring the array's first entry.
  SELECT coalesce(
    current_app_metadata() ->> 'role',
    current_app_metadata() -> 'roles' ->> 0
  );
$$;

/** True when ANY of the caller's roles matches — the array form of a role test. */
CREATE OR REPLACE FUNCTION app_has_role(p_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT coalesce(
    CASE
      WHEN jsonb_typeof(current_app_metadata() -> 'roles') = 'array'
        THEN EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(current_app_metadata() -> 'roles') AS r
           WHERE r = p_role
        )
      ELSE current_app_metadata() ->> 'role' = p_role
    END,
    false
  );
$$;

CREATE OR REPLACE FUNCTION is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT coalesce((current_app_metadata() ->> 'is_owner')::boolean, false);
$$;

CREATE OR REPLACE FUNCTION is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT app_has_role('SYS_SUPER_ADMIN');
$$;

CREATE OR REPLACE FUNCTION is_sys_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT app_has_role('SYS_ADMIN') OR app_has_role('SYS_SUPER_ADMIN');
$$;

CREATE OR REPLACE FUNCTION is_device()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT app_has_role('DEVICE');
$$;

/** The branch ids this caller may touch, from `app_metadata.branch_ids`. */
CREATE OR REPLACE FUNCTION current_branch_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT coalesce(
    ARRAY(
      SELECT value::uuid
      FROM jsonb_array_elements_text(
        coalesce(current_app_metadata() -> 'branch_ids', '[]'::jsonb)
      ) AS value
    ),
    '{}'::uuid[]
  );
$$;

/** Company-scope read: super admin sees all; everyone else their company. */
CREATE OR REPLACE FUNCTION can_see_company(p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT is_super_admin()
      OR (p_company IS NOT NULL AND p_company = current_company_id());
$$;

/** Branch-scope: owner / sys admin see the whole company, others their branches. */
CREATE OR REPLACE FUNCTION can_see_branch(p_company uuid, p_branch uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT can_see_company(p_company)
     AND (
       is_owner() OR is_sys_admin()
       OR (p_branch IS NOT NULL AND p_branch = ANY (current_branch_ids()))
     );
$$;

-- -----------------------------------------------------------------------------
-- Enable RLS on every table in the public schema (default deny).
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- `companies` — a row is visible only if it is the caller's tenant (or super admin).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS companies_select ON public.companies;
CREATE POLICY companies_select ON public.companies
  FOR SELECT TO authenticated
  USING (is_super_admin() OR id = current_company_id());

DROP POLICY IF EXISTS companies_update ON public.companies;
CREATE POLICY companies_update ON public.companies
  FOR UPDATE TO authenticated
  USING (is_owner() AND id = current_company_id())
  WITH CHECK (is_owner() AND id = current_company_id());

-- -----------------------------------------------------------------------------
-- `roles` — a global reference table: readable by any authenticated user.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS roles_select ON public.roles;
CREATE POLICY roles_select ON public.roles
  FOR SELECT TO authenticated
  USING (true);

-- -----------------------------------------------------------------------------
-- `settings_registry` — the catalogue of setting keys is global (no tenant
-- column), so it is readable by every authenticated user and writable by nobody
-- through RLS; the admin path uses the owner connection.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS settings_registry_select ON public.settings_registry;
CREATE POLICY settings_registry_select ON public.settings_registry
  FOR SELECT TO authenticated
  USING (true);

-- -----------------------------------------------------------------------------
-- Company-scoped catalogue + foundation tables.
--
-- SELECT: anyone in the company (super admin sees all).
-- INSERT/UPDATE/DELETE: owner or SYS_ADMIN (catalogue is admin-authored).
-- DEVICE is excluded from writes everywhere.
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'branches','warehouses','user_roles','user_branches',
    'settings_versions','devices','categories','colors','sizes','models',
    'model_images','customers','variants','code_templates','code_template_parts',
    'code_template_values','price_lists','price_list_items','device_cursors',
    'sync_outbox','change_log'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated
         USING (can_see_company(company_id))', t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I_write ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_write ON public.%I FOR ALL TO authenticated
         USING (can_see_company(company_id) AND NOT is_device() AND (is_owner() OR is_sys_admin()))
         WITH CHECK (can_see_company(company_id) AND NOT is_device() AND (is_owner() OR is_sys_admin()))',
      t, t);
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- Branch-scoped overrides.
--
-- `warehouses` — a BRANCH warehouse is visible only to its branch for branch
-- roles; an INSERT whose branch is not the caller's is refused (Phase 2 §5.D b).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS warehouses_select ON public.warehouses;
CREATE POLICY warehouses_select ON public.warehouses
  FOR SELECT TO authenticated
  USING (
    can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR branch_id IS NULL OR branch_id = ANY (current_branch_ids()))
  );

DROP POLICY IF EXISTS warehouses_write ON public.warehouses;
CREATE POLICY warehouses_write ON public.warehouses
  FOR ALL TO authenticated
  USING (
    can_see_company(company_id) AND NOT is_device()
    AND (is_owner() OR is_sys_admin()
         OR (branch_id IS NOT NULL AND branch_id = ANY (current_branch_ids())))
  )
  WITH CHECK (
    can_see_company(company_id) AND NOT is_device()
    AND (is_owner() OR is_sys_admin()
         OR (branch_id IS NOT NULL AND branch_id = ANY (current_branch_ids())))
  );

-- `user_branches` — branch roles see their own assignments only.
DROP POLICY IF EXISTS user_branches_select ON public.user_branches;
CREATE POLICY user_branches_select ON public.user_branches
  FOR SELECT TO authenticated
  USING (
    can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR user_id = current_user_id())
  );

-- `devices` — branch roles see only their branch's devices.
DROP POLICY IF EXISTS devices_select ON public.devices;
CREATE POLICY devices_select ON public.devices
  FOR SELECT TO authenticated
  USING (
    can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR branch_id IS NULL OR branch_id = ANY (current_branch_ids()))
  );

-- -----------------------------------------------------------------------------
-- `users` — DEVICE must not read it (Phase 2 §5.D e). A user reads their own
-- row; managers and admins read the company.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users
  FOR SELECT TO authenticated
  USING (
    NOT is_device()
    AND (
      is_super_admin()
      OR (can_see_company(company_id) AND (is_owner() OR is_sys_admin()
          OR id = current_user_id()))
    )
  );

DROP POLICY IF EXISTS users_write ON public.users;
CREATE POLICY users_write ON public.users
  FOR ALL TO authenticated
  USING (
    NOT is_device() AND can_see_company(company_id) AND (is_owner() OR is_sys_admin())
  )
  WITH CHECK (
    NOT is_device() AND can_see_company(company_id) AND (is_owner() OR is_sys_admin())
  );

-- -----------------------------------------------------------------------------
-- `permission_grants` — DEVICE must not read it; a user sees grants they
-- requested or that were approved for them; admins see the company's grants.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS permission_grants_select ON public.permission_grants;
CREATE POLICY permission_grants_select ON public.permission_grants
  FOR SELECT TO authenticated
  USING (
    NOT is_device()
    AND (
      is_super_admin()
      OR (can_see_company(company_id) AND (is_owner() OR is_sys_admin()
          OR requested_by = current_user_id() OR approved_by = current_user_id()))
    )
  );

DROP POLICY IF EXISTS permission_grants_write ON public.permission_grants;
CREATE POLICY permission_grants_write ON public.permission_grants
  FOR ALL TO authenticated
  USING (NOT is_device() AND can_see_company(company_id))
  WITH CHECK (NOT is_device() AND can_see_company(company_id));

-- -----------------------------------------------------------------------------
-- `audit_log` — INSERT by any authenticated actor; SELECT by owner/admin.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_log_select ON public.audit_log;
CREATE POLICY audit_log_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (can_see_company(company_id) AND (is_owner() OR is_sys_admin()));

DROP POLICY IF EXISTS audit_log_insert ON public.audit_log;
CREATE POLICY audit_log_insert ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id));

-- -----------------------------------------------------------------------------
-- `sync_outbox` / `change_log` — the DEVICE write path. A device may INSERT
-- rows for its own company; it may read the change feed for its company.
-- (Overrides the generic write policy above, which excluded DEVICE.)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS sync_outbox_device_insert ON public.sync_outbox;
CREATE POLICY sync_outbox_device_insert ON public.sync_outbox
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id));

DROP POLICY IF EXISTS change_log_device_insert ON public.change_log;
CREATE POLICY change_log_device_insert ON public.change_log
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id));

-- -----------------------------------------------------------------------------
-- `variant_code_links` — INSERT only, append-only. No UPDATE or DELETE policy
-- exists for any role (Phase 2 §5.D f); the trigger in 0001 is the belt.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS variant_code_links_select ON public.variant_code_links;
CREATE POLICY variant_code_links_select ON public.variant_code_links
  FOR SELECT TO authenticated
  USING (can_see_company(company_id));

DROP POLICY IF EXISTS variant_code_links_insert ON public.variant_code_links;
CREATE POLICY variant_code_links_insert ON public.variant_code_links
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id) AND NOT is_device());
