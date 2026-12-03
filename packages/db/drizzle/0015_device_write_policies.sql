-- =============================================================================
-- 0015_device_write_policies.sql
--
-- Devices write two things directly from the sync path: customers (spec §4.11 —
-- «طلب الموقع ينشئ العميل أو يحدّثه بنفس الرقم»، and the branch agent creates
-- customers offline) and attendance_events (already allowed by 0011).
--
-- 0005 gave `customers` the generic write policy, which excludes DEVICE, so a
-- device sync INSERT hit a permission error (found by tests/api/sync.test.ts).
-- The device may INSERT and UPDATE a customer; it may never DELETE one, and the
-- RLS company check still confines it to its own tenant.
-- =============================================================================
DROP POLICY IF EXISTS customers_device_write ON public.customers;

CREATE POLICY customers_device_write ON public.customers FOR INSERT TO authenticated
WITH
  CHECK (
    can_see_company (company_id)
    AND is_device ()
  );

DROP POLICY IF EXISTS customers_device_update ON public.customers;

CREATE POLICY customers_device_update ON public.customers FOR
UPDATE TO authenticated USING (
  can_see_company (company_id)
  AND is_device ()
)
WITH
  CHECK (
    can_see_company (company_id)
    AND is_device ()
  );

-- attendance_events: a device punches its own branch's staff (spec §4.9).
-- 0011 added the SELECT policy but no INSERT policy for the sync path.
DROP POLICY IF EXISTS attendance_device_sync_insert ON public.attendance_events;

CREATE POLICY attendance_device_sync_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (can_see_branch(company_id, branch_id) AND is_device());
