-- =============================================================================
-- 0038_role_claim_array.sql — `current_role_code()` must read the `roles` array
--
-- ## The defect
--
-- `0005_rls.sql` defines:
--
--     current_role_code() := current_app_metadata() ->> 'role'
--
-- but **no token this system issues carries a `role` key**. `Claims` in
-- `services/api/src/db/client.ts` carries `roles` — an **array** — and
-- `signAccessToken` copies it verbatim. So `current_role_code()` was always NULL, and:
--
--   * `is_sys_admin()` and `is_super_admin()` were always **false**, so every policy
--     written `is_owner() OR is_sys_admin()` refused a company-wide principal. The API
--     suite found this once the same array question was asked of `users_select`.
--   * `is_device()` was always false *and* NULL-comparable: `NOT is_device()` is the
--     first clause of `users_select`, and `NOT NULL` is NULL — which **filters every
--     row**. The identity stub used while refreshing a token carries `roles: []`, so
--     the user reload during a token refresh returned nothing and refresh answered 401.
--
-- ## Why this is a new migration and not an edit to 0005
--
-- `0005_rls.sql`, `0006_roles.sql` and `packages/db/seed/index.ts` are **frozen**: the
-- `security` job fails on any drift from the `phase3-done` tag (F5), because a later
-- phase silently rewriting the RLS contract is exactly the failure that guard exists to
-- prevent. The correction therefore *supersedes* the function rather than editing it —
-- which is also the right thing for a database: an applied migration is history, and
-- history is append-only.
--
-- ## The two behaviours
--
--   * `roles` array → first entry (a caller's primary role).
--   * empty/missing array → `''`, **not NULL**. `''` is a value no role code equals, so
--     `is_device()` is false rather than unknown, and `NOT is_device()` is true.
--   * `role` (singular) is kept as a fallback for any older claim that carried it.
-- =============================================================================

CREATE OR REPLACE FUNCTION current_role_code()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT coalesce(
    (SELECT jsonb_array_elements_text(current_app_metadata() -> 'roles') LIMIT 1),
    current_app_metadata() ->> 'role',
    ''
  );
$$;

-- `is_sys_admin()` asks the array directly so that a caller holding several roles is a
-- sys admin if **any** of them is one, not only if the first happens to be.
CREATE OR REPLACE FUNCTION is_sys_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT coalesce(
    (current_app_metadata() -> 'roles') ?| array['SYS_ADMIN', 'SYS_SUPER_ADMIN'],
    current_role_code() IN ('SYS_ADMIN', 'SYS_SUPER_ADMIN')
  );
$$;

-- The `authenticated`/`anon` roles need EXECUTE on the redefined functions; the grants
-- in `grant_app_role()` cover the original definitions, and `CREATE OR REPLACE` keeps
-- the same OID so those grants still apply. Calling it again is cheap and idempotent,
-- and it is what the migrations before this one do.
SELECT grant_app_role();
