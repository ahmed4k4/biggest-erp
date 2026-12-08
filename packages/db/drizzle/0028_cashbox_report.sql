-- =====================================================================
-- 0028 — cashbox report (Phase 6)
-- =====================================================================
--
-- ## The problem this replaces
--
-- The POS screen showed "expected cash, sales count, returns count, expenses count"
-- by issuing five separate queries plus one per movement kind. On a till with 200
-- movements that is 205 round trips over a mobile connection.
--
-- `fn_cashbox_report` returns the same data as one JSON document in one call.
--
-- ## Why an RPC and not a query in the route
--
-- The aggregation is `SECURITY INVOKER` arithmetic over tables the caller can
-- already read? No — `cash_movements` has no SELECT policy for `authenticated`
-- (the Worker reads it through `withRole` only for its own tests). Returning the
-- totals therefore needs the function to read as its owner, which makes it
-- `SECURITY DEFINER` — and that makes the scope check inside it mandatory, not
-- optional.
--
-- The function is read-only: it takes no lock and writes nothing.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_cashbox_report(uuid) — SECURITY DEFINER -> authenticated
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_cashbox_report(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company  uuid := public.fn_claim_company();
  v_session  cashbox_sessions%ROWTYPE;
  v_expected bigint;
  v_lines    jsonb;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT * INTO v_session
    FROM cashbox_sessions s
   WHERE s.id = p_session_id AND s.company_id = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- Who may read a till. The tenant check above already limits this to the caller's
  -- company. The rule is per ROLE, not per branch:
  --   * ACCOUNTANT / SYS_ADMIN / SYS_SUPER_ADMIN — company-wide, no branch needed
  --     (an accountant's `branch_ids` is empty by design, D-48, and reconciling
  --     every till is exactly their job);
  --   * BRANCH_MANAGER — only a till in a branch in their scope.
  -- Anyone else is refused.
  IF NOT (
       public.fn_claim_is_company_wide()
    OR EXISTS (
         SELECT 1 FROM user_roles r
          WHERE r.user_id = public.fn_claim_user()
            AND r.role_code IN ('ACCOUNTANT'::role_code, 'SYS_ADMIN'::role_code,
                                'SYS_SUPER_ADMIN'::role_code)
       )
    OR (
         EXISTS (
           SELECT 1 FROM user_roles r
            WHERE r.user_id = public.fn_claim_user()
              AND r.role_code = 'BRANCH_MANAGER'::role_code
         )
         AND public.fn_branch_in_scope(v_session.branch_id)
       )
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- The authoritative expected balance (invariant 14), not a re-derivation.
  v_expected := public.fn_cashbox_expected_balance(p_session_id);

  -- One row per kind, newest movement last: enough for the UI to draw a table
  -- without a second call, and stable in shape when a kind has no movements.
  SELECT coalesce(jsonb_agg(x ORDER BY x ->> 'kind'), '[]'::jsonb) INTO v_lines
    FROM (
      SELECT jsonb_build_object(
               'kind', k.kind,
               'count', coalesce(g.n, 0),
               'amount', coalesce(g.total, 0)
             ) AS x
        FROM (VALUES ('CASH_SALE'), ('RETURN_CASH'), ('EXPENSE'),
                     ('DEPOSIT'), ('WITHDRAWAL')) AS k(kind)
        LEFT JOIN (
          SELECT m.kind::text AS kind, count(*)::int AS n, sum(m.amount)::bigint AS total
            FROM cash_movements m
           WHERE m.session_id = p_session_id AND m.company_id = v_company
           GROUP BY m.kind
        ) g ON g.kind = k.kind
    ) rows;

  RETURN jsonb_build_object(
    'session_id',       p_session_id,
    'branch_id',        v_session.branch_id,
    'cashbox_id',       v_session.cashbox_id,
    'opened_at',        v_session.opened_at,
    'closed_at',        v_session.closed_at,
    'is_open',          v_session.closed_at IS NULL,
    'opening_balance',  v_session.opening_balance,
    'expected_cash',    v_expected,
    'counted_closing',  v_session.counted_closing,
    'difference',       v_session.difference,
    -- Counts named for the POS: sales is CASH_SALE, returns RETURN_CASH.
    -- `->>`/`->` (not `#>>` on the whole object) — the `-` operator was the bug: with
    -- an object on both sides it merges rather than extracts, so the fields were
    -- returning the aggregated amount instead of reading a column. The counts are
    -- taken from the breakdown array, which is the single source for both.
    'sales_count',      coalesce((SELECT (b ->> 'count')::bigint FROM jsonb_array_elements(v_lines) b
                                    WHERE b ->> 'kind' = 'CASH_SALE'), 0),
    'returns_count',    coalesce((SELECT (b ->> 'count')::bigint FROM jsonb_array_elements(v_lines) b
                                    WHERE b ->> 'kind' = 'RETURN_CASH'), 0),
    'expenses_count',   coalesce((SELECT (b ->> 'count')::bigint FROM jsonb_array_elements(v_lines) b
                                    WHERE b ->> 'kind' = 'EXPENSE'), 0),
    'breakdown',        v_lines
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_cashbox_report(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_cashbox_report(uuid) TO authenticated;

-- =============================================================================
-- The online-order pickup terminal state (used by 0029).
--
-- `ALTER TYPE … ADD VALUE` is its own transaction in this file's runner, and it
-- must be committed before any *statement* names the label. 0029's
-- `trg_online_order_state_guard` and `fn_pickup_online_order` both name
-- `PICKED_UP`, so the value has to exist by the time they are created — placing
-- it here (the migration before 0029) is what makes that true. It was missing
-- entirely, which made the guard fail to parse on every UPDATE of
-- `online_orders`, not only on a pickup.
-- =============================================================================
ALTER TYPE online_order_state ADD VALUE IF NOT EXISTS 'PICKED_UP';
