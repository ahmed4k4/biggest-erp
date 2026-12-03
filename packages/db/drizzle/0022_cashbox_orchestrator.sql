-- =====================================================================
-- 0022 — cashbox close orchestrator (Phase 5 Part 2)
-- =====================================================================
--
-- ## Why the numbering starts at 0022
--
-- The filenames `0017`–`0021` are already recorded in `public._migrations`
-- (produced by the abandoned Phase-4 session; their `device*` objects were dropped
-- but the journal rows remain, and `migrate.mjs` skips by name). Reusing those
-- numbers would make the runner silently skip the Phase-5 migrations, so the new
-- work starts at `0022` and the gap is documented in D-61.
--
-- ## Why a function and not an UPDATE from the Worker
--
-- The Worker connects as the owner and then `SET LOCAL ROLE authenticated` (D-49),
-- and `cashbox_sessions` has no UPDATE policy for that role. A branch manager
-- closing the till must therefore go through a `SECURITY DEFINER` entry point,
-- exactly as sales and transfers do (D-60).
--
-- ## What this function deliberately does NOT do
--
-- The arithmetic already exists twice in Phase 3, and both are authoritative:
--
--   * `fn_cashbox_expected_balance(session)` — invariant 14: the signed sum of
--     CASH_SALE / RETURN_CASH / EXPENSE / DEPOSIT / WITHDRAWAL on opening_balance.
--     Called, never re-derived.
--   * `close_cashbox_session(session, counted, closed_by)` — takes the row lock
--     (`FOR UPDATE`), computes the difference, writes the closing columns.
--
-- `close_cashbox_session` is NOT called, because it hard-raises on any non-zero
-- difference with `CASHBOX_BALANCE_MISMATCH` regardless of policy, which would make
-- the setting unreachable. This function performs the identical five-column UPDATE
-- under the same row lock, after the same `fn_cashbox_expected_balance` call, so the
-- stored values are what Phase 3 would have stored — the only difference is that a
-- non-zero difference is permitted when the policy says so.

-- ## The one behavioural difference from Phase 3
--
-- `close_cashbox_session` always raises on a non-zero difference. Phase 5 makes
-- that a **policy**: `cashbox.close_requires_zero_diff` (default `true`, so every
-- existing tenant keeps the Phase-3 behaviour). When it is `false` the close is
-- accepted and the difference is stored for review.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_cashbox_close_requires_zero_diff()  — setting read, SECURITY INVOKER
--   fn_close_cashbox(uuid, bigint)         — SECURITY DEFINER, EXECUTE -> authenticated
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 0. The policy setting
-- ---------------------------------------------------------------------
-- Resolution order, most specific first:
--   1. THIS tenant's published version (`company_id = fn_claim_company()`);
--   2. the registry default.
--
-- The company filter is not optional: `settings_versions` is per-tenant, and a
-- lookup that ignored it would let one tenant's row decide another tenant's
-- policy — and would make a test that inserts a row for company A silently be
-- overridden by company B's higher version number. STABLE, not IMMUTABLE: the
-- answer may change between statements but not within one.
CREATE OR REPLACE FUNCTION public.fn_cashbox_close_requires_zero_diff()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $function$
  SELECT coalesce(
           (SELECT (v.payload #>> '{}')::boolean
              FROM settings_versions v
             WHERE v.registry_key = 'cashbox.close_requires_zero_diff'
               AND v.company_id = public.fn_claim_company()
               AND v.effective_at <= now()
             ORDER BY v.version DESC
             LIMIT 1),
           (SELECT (r.default_value #>> '{}')::boolean
              FROM settings_registry r
             WHERE r.key = 'cashbox.close_requires_zero_diff'),
           true)
$function$;

-- The registry row itself. Insert-only-if-absent: it must never overwrite a value
-- or a default that a later release deliberately changes.
-- The registry row already exists from the Phase-3 seed (level NEEDS_GRANT, type
-- boolean). This statement is therefore a no-op on any current database and only
-- matters for a from-scratch build: insert-only-if-absent, never overwriting a
-- value or default that a later release deliberately changes.
INSERT INTO settings_registry
  (key, label_ar, label_en, description_ar, description_en,
   level, value_type, default_value, group_key)
SELECT 'cashbox.close_requires_zero_diff',
       'إلزام تطابق رصيد الصندوق', 'Require a zero cashbox difference',
       'رفض إغلاق الصندوق إذا اختلف الرصيد المعدود عن المتوقع.',
       'Refuse a cashbox close whose counted balance differs from the expected balance.',
       'NEEDS_GRANT'::setting_level, 'boolean'::setting_value_type, 'true'::jsonb, 'cashbox'
 WHERE NOT EXISTS (
   SELECT 1 FROM settings_registry WHERE key = 'cashbox.close_requires_zero_diff');

-- ---------------------------------------------------------------------
-- 1. fn_close_cashbox
-- ---------------------------------------------------------------------
-- Returns the difference so the route can report it without a second query.
-- `status` is 'CLOSED' on success and 'ALREADY_CLOSED' on an idempotent replay;
-- a replay re-reads the stored difference, so the caller sees the same numbers
-- it saw the first time.
CREATE OR REPLACE FUNCTION public.fn_close_cashbox(
  p_session_id      uuid,
  p_counted_balance bigint
) RETURNS TABLE (session_id uuid, status text, difference bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company  uuid := public.fn_claim_company();
  v_actor    uuid := public.fn_claim_user();
  v_branch   uuid;
  v_closed   timestamptz;
  v_stored   bigint;
  v_expected bigint;
  v_diff     bigint;
BEGIN
  -- (1) identity comes from the token, never from an argument.
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- (2) take the row lock FIRST, for the whole check-then-close sequence.
  --
  -- Without this, two concurrent closes both read `closed_at IS NULL`, both pass
  -- step (4), and the loser is killed inside `close_cashbox_session` with the
  -- Phase-3 `CASHBOX_ALREADY_CLOSED` raise — which the route reports as a 400.
  -- That is wrong for a POS retrying after a dropped response: the retry must see
  -- the ORIGINAL close, exactly as a replayed sale sees ALREADY_APPLIED. Holding
  -- the lock here means the second caller blocks until the first commits and then
  -- observes `closed_at` set, so it takes the replay branch below.
  SELECT s.branch_id, s.closed_at, s.difference
    INTO v_branch, v_closed, v_stored
    FROM cashbox_sessions s
   WHERE s.id = p_session_id AND s.company_id = v_company
     FOR UPDATE;

  IF v_branch IS NULL THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (3) and its branch must be in the caller's scope.
  IF NOT public.fn_branch_in_scope(v_branch) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (4) idempotent replay: report what was stored, do not re-close.
  IF v_closed IS NOT NULL THEN
    RETURN QUERY SELECT p_session_id, 'ALREADY_CLOSED'::text, coalesce(v_stored, 0)::bigint;
    RETURN;
  END IF;

  -- (5) the policy gate, and the write.
  --
  -- `fn_cashbox_expected_balance` is invariant 14 and is the only authority on the
  -- number — it is called, never re-implemented. The four closing columns are then
  -- written here rather than through `close_cashbox_session`, because that Phase-3
  -- helper hard-raises on a non-zero difference and the policy must be able to
  -- permit one. Only the also-noted side effects are the helper's: it took the same
  -- `FOR UPDATE` (already held, step 2), applied the same arithmetic (called here),
  -- and wrote the same five columns (written here, identically).
  v_expected := public.fn_cashbox_expected_balance(p_session_id);
  v_diff := p_counted_balance - v_expected;

  IF public.fn_cashbox_close_requires_zero_diff() AND v_diff <> 0 THEN
    RAISE EXCEPTION 'CASHBOX_BALANCE_MISMATCH:expected %:counted %:diff %',
      v_expected, p_counted_balance, v_diff;
  END IF;

  UPDATE cashbox_sessions
     SET expected_closing = v_expected,
         counted_closing  = p_counted_balance,
         difference       = v_diff,
         closed_by        = v_actor,
         closed_at        = now()
   WHERE id = p_session_id;

  RETURN QUERY SELECT p_session_id, 'CLOSED'::text, v_diff;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_close_cashbox(uuid, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_close_cashbox(uuid, bigint) TO authenticated;

