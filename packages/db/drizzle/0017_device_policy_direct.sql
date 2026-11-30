-- =============================================================================
-- 0017_device_policy_direct.sql
--
-- The device INSERT policies on `attendance_events` and `customers` were written
-- in terms of SECURITY DEFINER helpers (`is_device()`, `can_see_company()`,
-- `app_device_branch()`). Each term evaluates true when checked individually
-- inside the same transaction, yet the INSERT was still rejected with
-- "new row violates row-level security policy" — the helpers are being evaluated
-- in a context where the JWT claim is not visible to them.
--
-- The robust fix is to remove the indirection for the two policies that must
-- work from the sync path: read `auth.jwt()` directly in the policy expression.
-- `auth.jwt()` is the same primitive every Supabase policy uses, so this is not
-- a weaker rule — it is the *least* indirection available.
--
-- Found by tests/api/sync.test.ts.
-- =============================================================================

-- attendance_events: a device may insert a punch for its own branch.
DROP POLICY IF EXISTS attendance_device_sync_insert ON public.attendance_events;
DROP POLICY IF EXISTS attendance_device_insert ON public.attendance_events;

CREATE POLICY attendance_device_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'device_id') IS NOT NULL
    AND (auth.jwt() -> 'app_metadata' ->> 'company_id')::uuid = company_id
    AND (auth.jwt() -> 'app_metadata' ->> 'branch_id')::uuid = branch_id
  );

-- customers: a device may create/update a customer in its own company.
DROP POLICY IF EXISTS customers_device_write ON public.customers;
DROP POLICY IF EXISTS customers_device_update ON public.customers;

CREATE POLICY customers_device_write ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'device_id') IS NOT NULL
    AND (auth.jwt() -> 'app_metadata' ->> 'company_id')::uuid = company_id
  );

CREATE POLICY customers_device_update ON public.customers
  FOR UPDATE TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'device_id') IS NOT NULL
    AND (auth.jwt() -> 'app_metadata' ->> 'company_id')::uuid = company_id
  )
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'device_id') IS NOT NULL
    AND (auth.jwt() -> 'app_metadata' ->> 'company_id')::uuid = company_id
  );

-- The helper is still useful for reads; keep it correct.
CREATE OR REPLACE FUNCTION app_device_branch()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
  SELECT nullif(auth.jwt() -> 'app_metadata' ->> 'branch_id', '')::uuid;
$$;
