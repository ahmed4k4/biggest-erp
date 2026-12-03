-- =============================================================================
-- 0019_rls_search_path.sql
--
-- Root cause of the device-sync rejection (tests/api/sync.test.ts):
--
--   A policy expression is stored as text and re-parsed with the **querying
--   session's** `search_path`. `auth.jwt()` was resolving in psql (whose path
--   includes `auth`) but NOT from postgres.js, whose connection sets no
--   `search_path` for the `authenticated` role. The policy therefore evaluated
--   `auth.jwt()` as a function that could not be found -> NULL -> every
--   comparison false -> "new row violates row-level security policy".
--
-- Two independent fixes, both applied:
--   1. Give the `authenticated` / `anon` roles a `search_path` that includes
--      `auth`, so `auth.jwt()` resolves in every policy.
--   2. Keep the helper functions (which are SECURITY DEFINER with an explicit
--      `search_path = public, auth`) as the preferred form, and document that a
--      policy should call a helper rather than `auth.jwt()` directly.
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    ALTER ROLE authenticated SET search_path = public, auth;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    ALTER ROLE anon SET search_path = public, auth;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') THEN
    ALTER ROLE app_role SET search_path = public, auth;
  END IF;
END;
$$;

-- Rewrite the two device policies in terms of the SECURITY DEFINER helpers,
-- which carry their own `search_path` and therefore cannot be affected by the
-- caller's.
DROP POLICY IF EXISTS attendance_device_insert ON public.attendance_events;

CREATE POLICY attendance_device_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (
    is_device()
    AND can_see_company(company_id)
    AND branch_id = app_device_branch()
  );

DROP POLICY IF EXISTS customers_device_write ON public.customers;
DROP POLICY IF EXISTS customers_device_update ON public.customers;

CREATE POLICY customers_device_write ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (is_device() AND can_see_company(company_id));

CREATE POLICY customers_device_update ON public.customers
  FOR UPDATE TO authenticated
  USING (is_device() AND can_see_company(company_id))
  WITH CHECK (is_device() AND can_see_company(company_id));

-- `app_device_branch()` must read the claim through the same SECURITY DEFINER
-- path as everything else (it already sets search_path = public, auth).
CREATE OR REPLACE FUNCTION app_device_branch()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
  SELECT nullif(current_app_metadata() ->> 'branch_id', '')::uuid;
$$;

GRANT EXECUTE ON FUNCTION app_device_branch() TO authenticated, anon, app_role;
