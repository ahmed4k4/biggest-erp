-- =====================================================================
-- 0023 — attendance correction orchestrator (Phase 5 Part 2)
-- =====================================================================
--
-- ## Why a function
--
-- `attendance_events` is append-only (invariant 10) and its only INSERT policy is
-- `attendance_device_insert`, which requires `is_device()` AND the device's own
-- branch AND a matching `device_id`. A **user** correcting a punch is therefore
-- refused by RLS under the Worker's `authenticated` role (D-49). The audited way in
-- is one SECURITY DEFINER entry point, as for sales, transfers and the cashbox
-- (D-60).
--
-- ## What Phase 3 already enforces, and is NOT re-implemented here
--
--   * `trg_attendance_events_append_only` — UPDATE and DELETE are refused, so a
--     correction is a NEW row by construction. The original is never touched.
--   * `trg_attendance_correction_guard` — the correction must carry the same
--     `user_id`, `branch_id` and `kind` as the event it points at, and may not
--     itself be a correction (one level only).
--   * `trg_attendance_no_double_in` — a correction is exempted from the IN/OUT
--     pairing rule, because it supersedes a punch rather than adding one.
--   * `attendance_correction_complete` — a correction row must carry a non-empty
--     reason (>= 5 chars) and an `approved_by`.
--
-- This function adds the **authorisation** Phase 3 cannot express (which user may
-- correct whose punch, and how far back) and the **idempotency** the API needs.
--
-- ## The policy encoded here
--
--   * A company-wide principal (owner / SYS_ADMIN / SYS_SUPER_ADMIN) may correct
--     anything in the company.
--   * A BRANCH_MANAGER may correct anything in a branch in their scope.
--   * Anyone else may correct ONLY their own events, and only on the same work
--     date — a cashier fixing their own missed punch today. Corrections never
--     reach back through history.
--   * The reason must be at least 10 characters (stricter than the table's 5):
--     an audit trail whose entries say "fix" is not an audit trail.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_correct_attendance(uuid, jsonb, text) — SECURITY DEFINER -> authenticated
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_correct_attendance(
  p_original_event_id uuid,
  p_payload           jsonb,
  p_reason            text,
  p_client_uuid       uuid
) RETURNS TABLE (new_event_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company   uuid := public.fn_claim_company();
  v_actor     uuid := public.fn_claim_user();
  v_orig      attendance_events%ROWTYPE;
  v_happened  timestamptz;
  v_new       uuid;
  v_existing  uuid;
  v_is_manager boolean;
BEGIN
  -- (1) identity from the token only.
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- (2) the event must exist in this tenant.
  SELECT * INTO v_orig
    FROM attendance_events e
   WHERE e.id = p_original_event_id AND e.company_id = v_company;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (3) and its branch must be in the caller's scope. This is checked BEFORE the
  -- role question, so a manager of branch A cannot even probe branch B's ids.
  IF NOT public.fn_branch_in_scope(v_orig.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (4) who may correct this event?
  -- `user_roles` is read live rather than trusting the token's role list (D-48).
  v_is_manager :=
    public.fn_claim_is_company_wide()
    OR EXISTS (
      SELECT 1 FROM user_roles r
       WHERE r.user_id = v_actor
         AND r.role_code IN ('BRANCH_MANAGER'::role_code, 'SYS_ADMIN'::role_code,
                             'SYS_SUPER_ADMIN'::role_code)
    );

  IF NOT v_is_manager THEN
    IF v_orig.user_id <> v_actor THEN
      RAISE EXCEPTION 'CORRECTION_FORBIDDEN';
    END IF;
    -- Own event, but only today's. `work_date` is the business day, so a night
    -- shift crossing midnight is still "today" for the worker on it.
    IF v_orig.work_date <> to_char(now(), 'YYYY-MM-DD') THEN
      RAISE EXCEPTION 'CORRECTION_FORBIDDEN';
    END IF;
  END IF;

  -- (5) the reason is part of the record, not a formality.
  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'CORRECTION_REASON_TOO_SHORT';
  END IF;

  -- (6) idempotency: the same client_uuid returns the row it already wrote.
  SELECT e.id INTO v_existing
    FROM attendance_events e
   WHERE e.client_uuid = p_client_uuid LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing, 'ALREADY_APPLIED'::text;
    RETURN;
  END IF;

  -- (7) the corrected time. `happened_at` is optional; without it the correction
  -- restates the original instant (which is what "the punch was recorded against
  -- the wrong device but at the right time" means).
  v_happened := coalesce(
    NULLIF(p_payload ->> 'happened_at', '')::timestamptz,
    v_orig.happened_at_device
  );

  -- (8) insert a NEW row. Everything the guard checks is copied from the original:
  -- user, branch, kind. `status` and `points` are carried too, so the correction
  -- does not change the accounting unless the caller changes the time.
  INSERT INTO attendance_events (
    company_id, branch_id, user_id, device_id, kind, status, points,
    happened_at_device, happened_at_server,
    correction_of_id, correction_reason, approved_by,
    work_date, client_uuid
  ) VALUES (
    v_company, v_orig.branch_id, v_orig.user_id, v_orig.device_id, v_orig.kind,
    v_orig.status, v_orig.points,
    v_happened, now(),
    v_orig.id, btrim(p_reason), v_actor,
    to_char(v_happened, 'YYYY-MM-DD'), p_client_uuid
  )
  RETURNING id INTO v_new;

  RETURN QUERY SELECT v_new, 'CORRECTED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_correct_attendance(uuid, jsonb, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_correct_attendance(uuid, jsonb, text, uuid) TO authenticated;
