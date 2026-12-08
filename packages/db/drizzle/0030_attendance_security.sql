-- =====================================================================
-- 0030 — attendance recording orchestrator (Phase 6 / security debt)
-- =====================================================================
--
-- ## The debt this pays
--
-- Recording a punch was the 3rd `withSystem` site (D-49): the Worker took the
-- owner role just to insert one row, because `attendance_events.user_id` is a
-- foreign key to `users` and `users_select` deliberately hides staff from a device
-- (`NOT is_device()`) — so the FK check failed under RLS even for a correct row.
--
-- The owner-role insert worked, but it meant the *only* thing standing between a
-- device and an arbitrary employee's attendance was TypeScript. That authorisation
-- now lives here, in the same transaction, enforced for every caller.
--
-- ## The rule
--
-- A punch is recorded for a device's own branch, by that device, for an employee
-- who exists, is active and belongs to the same company. Nothing about the tenant,
-- the branch or the device comes from the payload: company and branch come from the
-- token, and the device is the token's own.
--
-- Phase-3's `fn_attendance_no_double_in` still runs unchanged, so a second IN on
-- the same day is still refused — this function does not re-implement it.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_record_attendance(uuid, text, uuid, uuid) — SECURITY DEFINER -> authenticated
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_record_attendance(
  p_user_id            uuid,
  p_kind               text,
  p_device_id          uuid,
  p_client_uuid        uuid,
  p_happened_at_device timestamptz DEFAULT NULL,
  p_work_date          date DEFAULT NULL
) RETURNS TABLE (event_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_claim_device uuid := nullif(auth.jwt() -> 'app_metadata' ->> 'device_id', '')::uuid;
  v_branch  uuid;
  v_existing uuid;
  v_event   uuid;
  v_kind    attendance_kind;
  v_happened timestamptz := coalesce(p_happened_at_device, now());
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- A punch is a device action. A user token has no `device_id`, and a punch
  -- recorded "as a person" would make the device column a lie.
  IF v_claim_device IS NULL THEN
    RAISE EXCEPTION 'DEVICE_REQUIRED';
  END IF;
  IF p_device_id IS NOT NULL AND p_device_id <> v_claim_device THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- The device must be ACTIVE and in this tenant, and its branch is the only
  -- branch a punch can belong to.
  --
  -- The two questions are separate and were conflated: `v_branch IS NULL` is true
  -- both for a device outside the tenant **and** for a device whose `branch_id` is
  -- NULL. `devices.branch_id` is nullable by design (a head-office device belongs to
  -- no branch), so a valid device was reported as `SCOPE_VIOLATION` — found by
  -- `tests/api_rls.sql` assertion 24, which was the first run this assertion ever
  -- had. Scope is answered by the lookups; the branch is a value that may be NULL.
  IF NOT EXISTS (
    SELECT 1 FROM devices d
     WHERE d.id = v_claim_device AND d.company_id = v_company AND d.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  SELECT d.branch_id INTO v_branch
    FROM devices d
   WHERE d.id = v_claim_device AND d.company_id = v_company AND d.status = 'ACTIVE';

  -- The employee: same tenant, active. This is the authorisation the RLS policy on
  -- `users` cannot give a device, now enforced for every caller rather than only
  -- for the route that remembered to.
  IF NOT EXISTS (
    SELECT 1 FROM users u
     WHERE u.id = p_user_id AND u.company_id = v_company AND u.is_active
  ) THEN
    RAISE EXCEPTION 'ATTENDANCE_USER_OUT_OF_SCOPE';
  END IF;

  BEGIN
    v_kind := upper(p_kind)::attendance_kind;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'ATTENDANCE_KIND_INVALID:%', p_kind;
  END;

  SELECT e.id INTO v_existing
    FROM attendance_events e WHERE e.client_uuid = p_client_uuid LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing, 'ALREADY_APPLIED'::text;
    RETURN;
  END IF;

  INSERT INTO attendance_events (
    company_id, branch_id, user_id, device_id, kind, status, points,
    happened_at_device, happened_at_server, work_date, client_uuid
  ) VALUES (
    v_company, v_branch, p_user_id, v_claim_device, v_kind, 'ON_TIME', 0,
    v_happened, now(), coalesce(p_work_date, v_happened::date), p_client_uuid
  ) RETURNING id INTO v_event;

  RETURN QUERY SELECT v_event, 'APPLIED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_record_attendance(uuid, text, uuid, uuid, timestamptz, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_record_attendance(uuid, text, uuid, uuid, timestamptz, date) TO authenticated;
