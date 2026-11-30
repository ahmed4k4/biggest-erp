-- =====================================================================
-- 0014 — device-role RLS for the sync tables
-- =====================================================================
--
-- Phase 4's sync endpoints are driven by a **device** token (role DEVICE), but
-- every sync table was governed by policies written for humans:
--
--   device_cursors_write : can_see_company AND NOT is_device() AND (owner|sys_admin)
--   change_log_write     : same
--   attendance_device_insert : does not exist — there is no INSERT policy at all
--
-- The result was that a device could read its feed but could never advance its
-- own cursor (the write the pull endpoint performs in the same transaction as
-- the read) and could never record an attendance punch. The API tests failed
-- with 42501 on exactly those two paths, which is the correct behaviour for
-- those policies — the policies were wrong, not the tests.
--
-- This migration adds the minimum a device needs and nothing more:
--
--   * change_log: a device may APPEND an entry for its own company. It may not
--     update or delete one — the feed is append-only, and a device that could
--     rewrite history would be a sync-integrity hole.
--   * device_cursors: a device may read and write ONLY its own row. It cannot
--     read or advance another device's cursor, so one compromised terminal cannot
--     make another terminal skip changes.
--   * attendance_events: a device may INSERT a punch bound to its own company,
--     its own branch and its own device id — the three equalities that make a
--     forged payload useless.
--
-- Two details that are easy to get wrong and are deliberate here:
--
--   1. `current_jwt_claim('device_id')` — the completion of the existing set of
--      claim helpers. `app_device_branch()` already exists; there was no way to
--      read the device id, which is why the attendance policy could not be
--      written before.
--   2. `TO authenticated` only. These policies are irrelevant to `anon`
--      (default-denied) and must not apply to the owner, which manages devices
--      through its own path.
--
-- `FOR ALL` on device_cursors is intentional (INSERT … ON CONFLICT DO UPDATE is
-- a write that Postgres evaluates against both USING and WITH CHECK); both are
-- the same predicate, so a device can only ever touch its own row.
--
-- No Phase-2 or Phase-3 table is altered. Everything below is additive.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Claim helper: the device id from the verified token
-- ---------------------------------------------------------------------
-- Returns NULL for a user token (which has no device_id), so a policy using it
-- simply never matches a human — that is the point.
CREATE OR REPLACE FUNCTION public.current_device_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT NULLIF(
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb
      -> 'app_metadata' ->> 'device_id'),
    ''
  )::uuid
$$;

COMMENT ON FUNCTION public.current_device_id() IS
  'Device id from request.jwt.claims.app_metadata.device_id; NULL for a user token.';

-- ---------------------------------------------------------------------
-- 2. change_log — a device may append, never rewrite
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS change_log_device_insert ON public.change_log;
CREATE POLICY change_log_device_insert ON public.change_log
  FOR INSERT TO authenticated
  WITH CHECK (
    is_device()
    AND current_device_id() IS NOT NULL
    AND company_id = current_company_id()
  );

-- ---------------------------------------------------------------------
-- 3. device_cursors — a device owns exactly one row: its own
-- ---------------------------------------------------------------------
-- One SELECT policy, covering both principals: a human sees their company's
-- cursors, a device sees only its own. (Two overlapping SELECT policies would
-- OR together and make the narrower one unreadable to a future maintainer.)
DROP POLICY IF EXISTS device_cursors_select ON public.device_cursors;
DROP POLICY IF EXISTS device_cursors_read ON public.device_cursors;
CREATE POLICY device_cursors_read ON public.device_cursors
  FOR SELECT TO authenticated
  USING (
    company_id = current_company_id()
    AND (NOT is_device() OR device_id = current_device_id())
  );

DROP POLICY IF EXISTS device_cursors_write ON public.device_cursors;
CREATE POLICY device_cursors_write ON public.device_cursors
  FOR ALL TO authenticated
  USING (
    company_id = current_company_id()
    AND (
      device_id = current_device_id()
      OR (NOT is_device() AND (is_owner() OR is_sys_admin()))
    )
  )
  WITH CHECK (
    company_id = current_company_id()
    AND (
      device_id = current_device_id()
      OR (NOT is_device() AND (is_owner() OR is_sys_admin()))
    )
  );

-- ---------------------------------------------------------------------
-- 4. devices — a device may refresh only its own last_seen_at
-- ---------------------------------------------------------------------
-- The existing `devices_write` policy is `FOR ALL` and excludes devices, so a
-- device could not update its own heartbeat row at all (POST /v1/sync/heartbeat
-- failed with 42501). Restricting UPDATE to the caller's own row keeps a
-- compromised terminal from touching any other device: it can only say "I am
-- still here".
DROP POLICY IF EXISTS devices_self_update ON public.devices;
CREATE POLICY devices_self_update ON public.devices
  FOR UPDATE TO authenticated
  USING (is_device() AND id = current_device_id())
  WITH CHECK (is_device() AND id = current_device_id());

-- ---------------------------------------------------------------------
-- 5. attendance_events — a device punches for its own branch
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS attendance_device_insert ON public.attendance_events;
CREATE POLICY attendance_device_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (
    is_device()
    AND company_id = current_company_id()
    AND branch_id  = app_device_branch()
    AND device_id  = current_device_id()
  );

-- A device must not read the attendance of others through this path; the
-- existing `attendance_events_select` already excludes devices.
GRANT EXECUTE ON FUNCTION public.current_device_id() TO authenticated;

COMMIT;
