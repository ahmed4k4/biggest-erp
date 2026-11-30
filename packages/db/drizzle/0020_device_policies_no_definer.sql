-- =============================================================================
-- 0020_device_policies_no_definer.sql
--
-- Final root cause of the device-sync rejection (tests/api/sync.test.ts).
--
-- `attendance_device_insert` called `app_device_branch()`, a SECURITY DEFINER
-- function. Called directly it returns the device's branch; called from inside a
-- policy it returned NULL, because the policy is evaluated as the table owner
-- and the definer function's own `search_path`/role context resolves the JWT
-- setting differently. Every term of the predicate therefore *looked* true in a
-- manual probe while the insert was still rejected.
--
-- The fix is to remove the function from the policy entirely and read the
-- session setting directly. `current_setting(...)` has no search_path, no
-- definer, and no role dependency — it reads exactly what `withRole` set.
--
-- This is the plainest possible expression of the rule:
--   a device may insert a punch only for its own branch.
-- =============================================================================

DROP POLICY IF EXISTS attendance_device_insert ON public.attendance_events;

CREATE POLICY attendance_device_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (
    nullif(current_setting('request.jwt.claims', true), '')::jsonb
      -> 'app_metadata' ->> 'device_id' IS NOT NULL
    AND (
      nullif(current_setting('request.jwt.claims', true), '')::jsonb
        -> 'app_metadata' ->> 'company_id'
    )::uuid = company_id
    AND (
      nullif(current_setting('request.jwt.claims', true), '')::jsonb
        -> 'app_metadata' ->> 'branch_id'
    )::uuid = branch_id
  );

-- Same treatment for customers: no definer, no search_path, just the setting.
DROP POLICY IF EXISTS customers_device_write ON public.customers;
DROP POLICY IF EXISTS customers_device_update ON public.customers;

CREATE POLICY customers_device_write ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (
    nullif(current_setting('request.jwt.claims', true), '')::jsonb
      -> 'app_metadata' ->> 'device_id' IS NOT NULL
    AND (
      nullif(current_setting('request.jwt.claims', true), '')::jsonb
        -> 'app_metadata' ->> 'company_id'
    )::uuid = company_id
  );

CREATE POLICY customers_device_update ON public.customers
  FOR UPDATE TO authenticated
  USING (
    nullif(current_setting('request.jwt.claims', true), '')::jsonb
      -> 'app_metadata' ->> 'device_id' IS NOT NULL
    AND (
      nullif(current_setting('request.jwt.claims', true), '')::jsonb
        -> 'app_metadata' ->> 'company_id'
    )::uuid = company_id
  )
  WITH CHECK (
    nullif(current_setting('request.jwt.claims', true), '')::jsonb
      -> 'app_metadata' ->> 'device_id' IS NOT NULL
    AND (
      nullif(current_setting('request.jwt.claims', true), '')::jsonb
        -> 'app_metadata' ->> 'company_id'
    )::uuid = company_id
  );
