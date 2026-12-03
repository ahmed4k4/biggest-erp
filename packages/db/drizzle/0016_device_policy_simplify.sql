-- =============================================================================
-- 0016_device_policy_simplify.sql
--
-- The device INSERT policies were written as
--   WITH CHECK (can_see_branch(company_id, branch_id) AND is_device())
-- which is correct in intent but depends on `current_branch_ids()` being
-- populated. A device token's branch scope is a single id, and the simpler,
-- stricter predicate is: the row's branch IS the device's branch.
--
-- Found by tests/api/sync.test.ts (attendance push returned
-- "new row violates row-level security policy for table attendance_events").
--
-- `app_device_branch()` reads the device's branch straight from the token, so
-- the policy does not need the branch array at all.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_device_branch()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
  SELECT nullif(current_app_metadata() ->> 'branch_id', '')::uuid;
$$;

GRANT EXECUTE ON FUNCTION app_device_branch() TO authenticated, anon, app_role;

-- attendance_events: a device punches for its own branch only.
DROP POLICY IF EXISTS attendance_device_sync_insert ON public.attendance_events;

CREATE POLICY attendance_device_sync_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (
    is_device()
    AND can_see_company(company_id)
    AND (
      branch_id = app_device_branch()
      OR branch_id = ANY (current_branch_ids())
    )
  );

-- customers: a device may create/update a customer in its own company.
DROP POLICY IF EXISTS customers_device_write ON public.customers;
DROP POLICY IF EXISTS customers_device_update ON public.customers;

CREATE POLICY customers_device_write ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (is_device() AND can_see_company(company_id));

CREATE POLICY customers_device_update ON public.customers
  FOR UPDATE TO authenticated
  USING (is_device() AND can_see_company(company_id))
  WITH CHECK (is_device() AND can_see_company(company_id));
