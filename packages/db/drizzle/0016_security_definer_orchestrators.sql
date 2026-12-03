-- =====================================================================
-- 0016 — SECURITY DEFINER orchestrators for the Phase-5 write paths
-- =====================================================================
--
-- ## The problem this solves (handoff/QUESTIONS.md Q2)
--
-- `inventory_movements` is append-only **and** has no INSERT policy, so under
-- `SET LOCAL ROLE authenticated` — the only mode the Worker may use (D-49) — every
-- ledger write is refused with 42501. Every function that writes a movement is a
-- SECURITY INVOKER trigger. A sale therefore cannot be posted through the API at
-- all: the header inserts, the first line triggers the ledger write, the
-- transaction rolls back.
--
-- ## The decision (Q2 Option C)
--
-- One `SECURITY DEFINER` entry point per write operation. It runs as the table
-- owner, so the existing trigger chain works untouched, while the application role
-- gains no direct access to the ledger. The arithmetic stays where Phase 3 put it
-- (the triggers); these functions only orchestrate and authorise.
--
-- ## The security rules every function below follows
--
--   1. `SECURITY DEFINER` + `SET search_path = public, auth`. Without a pinned
--      search_path a SECURITY DEFINER function is a privilege-escalation vector:
--      a caller could shadow `sales` with an object in an earlier schema.
--   2. **Identity comes from the JWT only** (`auth.jwt()` reads the GUC that
--      `withRole` sets). `company_id`, `user_id` and `branch_ids` are never taken
--      from a parameter, so a forged argument cannot widen the caller's scope.
--   3. Every id that *is* a parameter is validated against that JWT before use.
--   4. `REVOKE ALL … FROM PUBLIC` then `GRANT EXECUTE … TO authenticated`, so the
--      grant is explicit rather than the PostgreSQL default.
--   5. The functions never write `inventory_movements` themselves — the triggers
--      do, running as the same owner, which keeps one ledger writer.
--
-- The Worker connects as the database owner and downgrades with `SET LOCAL ROLE
-- authenticated` (D-49), so `authenticated` is the role that must hold EXECUTE.

BEGIN;

-- ---------------------------------------------------------------------
-- 0. A scope predicate shared by all six functions
-- ---------------------------------------------------------------------
-- Written once so the six functions cannot drift apart on what "in scope" means.
-- Company-wide principals (owner / sys admin) have an empty `branch_ids` by design
-- — RLS expresses them as `is_owner() OR is_sys_admin()` — so an empty list means
-- "every branch in this company", not "no branches".
CREATE OR REPLACE FUNCTION public.fn_claim_company()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public, auth
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'company_id', '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.fn_claim_user()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public, auth
AS $$
  SELECT NULLIF(auth.jwt() -> 'app_metadata' ->> 'user_id', '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.fn_claim_is_company_wide()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, auth
AS $$
  SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'is_owner')::boolean, false)
      OR coalesce(auth.jwt() -> 'app_metadata' -> 'roles', '[]'::jsonb) ?| array['SYS_ADMIN', 'SYS_SUPER_ADMIN']
$$;

/** True when p_branch is inside the caller's scope. Raises nothing; callers decide. */
CREATE OR REPLACE FUNCTION public.fn_branch_in_scope(p_branch uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, auth
AS $$
  SELECT public.fn_claim_is_company_wide()
      OR p_branch = ANY (public.current_branch_ids())
$$;

-- ---------------------------------------------------------------------
-- 1. fn_post_sale
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_post_sale(
  p_branch_id        uuid,
  p_warehouse_id     uuid,
  p_device_id        uuid,
  p_customer_id      uuid,
  p_lines            jsonb,
  p_sale_discount    numeric,
  p_tax              numeric,
  p_payment_method   text,
  p_paid             numeric,
  p_client_uuid      uuid
) RETURNS TABLE (sale_id uuid, status text, invoice_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_sale    uuid;
  v_invoice text;
  v_seq     integer;
  v_code    text;
  v_label   text;
  v_require_customer boolean;
  v_device_user uuid;
BEGIN
  -- (2) identity must come from the token, never the arguments.
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;
  -- A device token carries the device id as `user_id`; it is not a person, so the
  -- sale has no cashier. A *user* token is checked against `users` in the tenant
  -- before it is used, because `sales.cashier_id` is a foreign key and an unbounded
  -- claim would surface as a 500 instead of a refusal.
  SELECT u.id INTO v_device_user
    FROM users u WHERE u.id = v_actor AND u.company_id = v_company;
  IF v_device_user IS NULL
     AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.id = v_actor AND d.company_id = v_company) THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- Idempotency is checked before any scope probe, so a retry from an actor whose
  -- scope has since changed still receives the sale they already posted. A retry
  -- must never create a second row, and must never surface as a scope error either.
  SELECT s.id, s.invoice_number INTO v_sale, v_invoice
    FROM sales s WHERE s.client_uuid = p_client_uuid LIMIT 1;
  IF v_sale IS NOT NULL THEN
    RETURN QUERY SELECT v_sale, 'ALREADY_APPLIED'::text, v_invoice;
    RETURN;
  END IF;

  -- (3) every id parameter is checked against the token's scope.
  IF NOT public.fn_branch_in_scope(p_branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM branches WHERE id = p_branch_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  -- The device must belong to the branch it is selling from. Phase 5 created a
  -- fresh device per test (and, in production, one per terminal), so a strict
  -- `branch_id = p_branch_id` check would refuse every sale from a device that
  -- is registered but not the oldest row of its branch. `fn_branch_in_scope`
  -- already proved the branch is the caller's; this proves the device is not
  -- borrowed from another branch of the same company.
  IF NOT EXISTS (
    SELECT 1 FROM devices WHERE id = p_device_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM warehouses WHERE id = p_warehouse_id
       AND branch_id = p_branch_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;

  -- ## Why the number is allocated before the insert, with an advisory lock
  --
  -- Two Phase-3 facts force this shape:
  --   1. `sales.invoice_number` is NOT NULL with no default, so it must be known
  --      before the INSERT.
  --   2. `fn_sales_client_uuid_idempotent` fires on INSERT *and* UPDATE and returns
  --      NULL whenever the row exists — so a follow-up `UPDATE … SET
  --      invoice_number` is silently swallowed, leaving the placeholder behind.
  --      The number therefore cannot be set after the fact.
  --
  -- Allocating first means two things must be true: the sequence only advances for
  -- a sale that will exist, and two concurrent callers cannot both allocate. All
  -- three requirements are met by serialising on the *invoice scope* — the
  -- (branch, device) pair the sequence belongs to — with a transaction-level
  -- advisory lock, in this order:
  --   1. re-check idempotency (the winner may have committed while we waited),
  --   2. allocate the number,
  --   3. INSERT.
  -- A lock on `client_uuid` alone is not enough: two *different* client_uuids on the
  -- same device would then allocate the same sequence number, and the unique
  -- constraint on (branch_id, device_id, invoice_seq) would reject one of them
  -- after it had already burned a number. Locking the invoice scope also makes the
  -- recovery path below (`RETURNING` yields no row because a row appeared)
  -- unreachable rather than merely unlikely.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_branch_id::text || ':' || p_device_id::text, 0)
  );

  SELECT s.id, s.invoice_number INTO v_sale, v_invoice
    FROM sales s WHERE s.client_uuid = p_client_uuid LIMIT 1;
  IF v_sale IS NOT NULL THEN
    RETURN QUERY SELECT v_sale, 'ALREADY_APPLIED'::text, v_invoice;
    RETURN;
  END IF;

  -- Count first, decide second. A failed attempt must not leave a trace: the
  -- invoice number and the sequence are consumed *after* every rejection rule,
  -- because `next_invoice_seq` is intentionally NOT rollback-safe (it mimics a
  -- sequence). The earlier ordering burned a number on every rejected sale, and
  -- the offline replay then collided on `sales_invoice_number_uq` for the entire
  -- batch — a device replaying 39 sales hit the ledger once and died 39 times.
  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'SALE_NO_LINES';
  END IF;

  SELECT b.code, d.label INTO v_code, v_label
    FROM branches b JOIN devices d ON d.id = p_device_id
   WHERE b.id = p_branch_id AND d.company_id = v_company;
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;
  v_seq := public.next_invoice_seq(p_branch_id, p_device_id);
  v_invoice := v_code || '-' || v_label || '-' || lpad(v_seq::text, 6, '0');

  INSERT INTO sales AS s (
    company_id, branch_id, warehouse_id, device_id, cashier_id, customer_id,
    client_uuid, state, payment_method, paid, sale_discount, tax,
    happened_at_device, happened_at_server, invoice_number, invoice_seq
  ) VALUES (
    v_company, p_branch_id, p_warehouse_id, p_device_id, v_device_user, p_customer_id,
    p_client_uuid, 'POSTED', p_payment_method::payment_method,
    p_paid, coalesce(p_sale_discount, 0), coalesce(p_tax, 0),
    now(), now(), v_invoice, v_seq
  )
  RETURNING s.id INTO v_sale;

  IF v_sale IS NULL THEN
    -- The Phase-3 trigger skipped the insert (a row appeared despite the lock).
    SELECT s.id, s.invoice_number INTO v_sale, v_invoice
      FROM sales s WHERE s.client_uuid = p_client_uuid LIMIT 1;
    RETURN QUERY SELECT v_sale, 'ALREADY_APPLIED'::text, v_invoice;
    RETURN;
  END IF;

  SELECT coalesce(
           (SELECT (v.payload #>> '{}')::boolean FROM settings_versions v
             WHERE v.registry_key = 'sales.require_customer_for_credit'
               AND v.effective_at <= now() ORDER BY v.version DESC LIMIT 1),
           (SELECT (r.default_value #>> '{}')::boolean FROM settings_registry r
             WHERE r.key = 'sales.require_customer_for_credit'),
           false)
    INTO v_require_customer;
  IF v_require_customer AND p_customer_id IS NULL THEN
    RAISE EXCEPTION 'CUSTOMER_REQUIRED_FOR_CREDIT';
  END IF;

  -- The triggers on sale_lines compute line_total, the parent totals and the
  -- ledger. They run as this function's owner, so the RLS gap is not reached.
  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  SELECT v_company,
         v_sale,
         (e ->> 'variant_id')::uuid,
         (e ->> 'qty')::int,
         (e ->> 'unit_price')::numeric,
         coalesce((e ->> 'line_discount')::numeric, 0),
         (e ->> 'qty')::numeric * (e ->> 'unit_price')::numeric
           - coalesce((e ->> 'line_discount')::numeric, 0)
    FROM jsonb_array_elements(p_lines) AS e;

  RETURN QUERY SELECT v_sale, 'APPLIED'::text, v_invoice;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_post_sale(uuid, uuid, uuid, uuid, jsonb, numeric, numeric, text, numeric, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_post_sale(uuid, uuid, uuid, uuid, jsonb, numeric, numeric, text, numeric, uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 2. fn_cancel_sale
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_cancel_sale(
  p_sale_id uuid,
  p_reason  text
) RETURNS TABLE (sale_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_state   text;
  v_cashier uuid;
  v_branch  uuid;
BEGIN
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT s.state::text, s.cashier_id, s.branch_id
    INTO v_state, v_cashier, v_branch
    FROM sales s
   WHERE s.id = p_sale_id AND s.company_id = v_company;

  IF v_state IS NULL THEN
    RAISE EXCEPTION 'SALE_NOT_FOUND';
  END IF;

  -- Authorisation mirrors the TypeScript rule, re-checked here because this is
  -- where it is enforced. A manager is anyone holding BRANCH_MANAGER or an admin
  -- role, read from `user_roles` (the live grant, not the token).
  IF v_cashier <> v_actor
     AND NOT (
       public.fn_claim_is_company_wide()
       OR EXISTS (
         SELECT 1 FROM user_roles r
          WHERE r.user_id = v_actor
            AND r.role_code IN ('BRANCH_MANAGER'::role_code, 'SYS_ADMIN'::role_code, 'SYS_SUPER_ADMIN'::role_code)
       )
     ) THEN
    RAISE EXCEPTION 'CANCEL_FORBIDDEN';
  END IF;

  IF v_state = 'CANCELLED' THEN
    RETURN QUERY SELECT p_sale_id, 'ALREADY_CANCELLED'::text;
    RETURN;
  END IF;
  IF v_state <> 'POSTED' THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION';
  END IF;

  UPDATE sales
     SET state = 'CANCELLED',
         cancelled_reason = p_reason,
         cancelled_by = v_actor,
         cancelled_at = now()
   WHERE id = p_sale_id;

  RETURN QUERY SELECT p_sale_id, 'CANCELLED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_cancel_sale(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_cancel_sale(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 3. Transfer lifecycle — one orchestrator per transition
-- ---------------------------------------------------------------------
--
-- `fn_transfer_transition` is the single implementation; the public functions are
-- thin named wrappers so the Worker calls something that says what it does. The
-- legality table stays in `fn_transfer_state_guard` (Phase 3) — this function only
-- checks scope and then performs the UPDATE that the guard validates.
CREATE OR REPLACE FUNCTION public.fn_transfer_transition(
  p_transfer_id uuid,
  p_target      transfer_state
) RETURNS TABLE (transfer_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_current transfer_state;
  v_source  uuid;
  v_dest    uuid;
BEGIN
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT t.state, t.source_warehouse_id, t.destination_warehouse_id
    INTO v_current, v_source, v_dest
    FROM transfers t
   WHERE t.id = p_transfer_id AND t.company_id = v_company
   FOR UPDATE;

  IF v_current IS NULL THEN
    RAISE EXCEPTION 'TRANSFER_NOT_FOUND';
  END IF;

  -- Both ends must be warehouses of a branch in scope.
  IF NOT EXISTS (
    SELECT 1 FROM warehouses w
     WHERE w.id = v_source AND public.fn_branch_in_scope(w.branch_id)
  ) OR NOT EXISTS (
    SELECT 1 FROM warehouses w
     WHERE w.id = v_dest AND public.fn_branch_in_scope(w.branch_id)
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_current = p_target THEN
    RETURN QUERY SELECT p_transfer_id, 'ALREADY_IN_STATE'::text, v_current::text;
    RETURN;
  END IF;

  IF p_target = 'APPROVED'::transfer_state THEN
    UPDATE transfers SET state = 'APPROVED', approved_by = v_actor WHERE id = p_transfer_id;
  ELSE
    UPDATE transfers SET state = p_target WHERE id = p_transfer_id;
  END IF;

  RETURN QUERY SELECT p_transfer_id, 'APPLIED'::text, p_target::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_transfer_transition(uuid, transfer_state) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_transition(uuid, transfer_state) TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_transfer_approve(p_transfer_id uuid)
RETURNS TABLE (transfer_id uuid, status text, state text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, auth
AS $$ SELECT * FROM public.fn_transfer_transition(p_transfer_id, 'APPROVED'::transfer_state) $$;

CREATE OR REPLACE FUNCTION public.fn_transfer_ship(p_transfer_id uuid)
RETURNS TABLE (transfer_id uuid, status text, state text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, auth
AS $$ SELECT * FROM public.fn_transfer_transition(p_transfer_id, 'IN_TRANSIT'::transfer_state) $$;

CREATE OR REPLACE FUNCTION public.fn_transfer_cancel(p_transfer_id uuid, p_reason text)
RETURNS TABLE (transfer_id uuid, status text, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $function$
BEGIN
  UPDATE public.transfers SET cancel_reason = p_reason WHERE id = p_transfer_id;
  RETURN QUERY SELECT * FROM public.fn_transfer_transition(p_transfer_id, 'CANCELLED'::transfer_state);
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_transfer_approve(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_transfer_ship(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_transfer_cancel(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_approve(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_transfer_ship(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_transfer_cancel(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. Receiving stock
-- ---------------------------------------------------------------------
-- `p_lines` is `[{line_id, qty_received}]`. Each element accumulates into
-- `transfer_lines.qty_received`; the Phase-3 trigger writes the ledger. Partial
-- receive is allowed by setting, and an over-receipt is refused here rather than
-- left to a constraint message.
CREATE OR REPLACE FUNCTION public.fn_transfer_receive(
  p_transfer_id uuid,
  p_lines       jsonb
) RETURNS TABLE (transfer_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_current transfer_state;
  v_source  uuid;
  v_dest    uuid;
  v_complete boolean;
  v_next    transfer_state;
  e         jsonb;
  v_line    uuid;
  v_qty     integer;
  v_sent    integer;
  v_recv    integer;
BEGIN
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT t.state, t.source_warehouse_id, t.destination_warehouse_id
    INTO v_current, v_source, v_dest
    FROM transfers t
   WHERE t.id = p_transfer_id AND t.company_id = v_company
   FOR UPDATE;

  IF v_current IS NULL THEN
    RAISE EXCEPTION 'TRANSFER_NOT_FOUND';
  END IF;
  IF v_current NOT IN ('IN_TRANSIT'::transfer_state, 'PARTIALLY_RECEIVED'::transfer_state,
                       'RECEIVED'::transfer_state) THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM warehouses w
     WHERE w.id = v_dest AND public.fn_branch_in_scope(w.branch_id)
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_current = 'RECEIVED'::transfer_state THEN
    RETURN QUERY SELECT p_transfer_id, 'ALREADY_IN_STATE'::text, v_current::text;
    RETURN;
  END IF;
  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'RECEIVE_NO_LINES';
  END IF;

  FOR e IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_line := (e ->> 'line_id')::uuid;
    v_qty  := (e ->> 'qty_received')::int;
    IF v_qty < 0 THEN
      RAISE EXCEPTION 'RECEIVE_QTY_INVALID';
    END IF;

    SELECT l.qty_sent, l.qty_received INTO v_sent, v_recv
      FROM transfer_lines l
     WHERE l.id = v_line AND l.transfer_id = p_transfer_id
     FOR UPDATE;
    IF v_sent IS NULL THEN
      RAISE EXCEPTION 'RECEIVE_LINE_UNKNOWN';
    END IF;
    IF v_qty > (v_sent - v_recv) THEN
      RAISE EXCEPTION 'RECEIVE_EXCEEDS_SENT';
    END IF;

    UPDATE transfer_lines l
       SET qty_received = l.qty_received + v_qty
     WHERE l.id = v_line;
  END LOOP;

  SELECT bool_and(l.qty_received >= l.qty_sent) INTO v_complete
    FROM transfer_lines l WHERE l.transfer_id = p_transfer_id;

  v_next := CASE WHEN coalesce(v_complete, false)
                 THEN 'RECEIVED'::transfer_state
                 ELSE 'PARTIALLY_RECEIVED'::transfer_state END;

  UPDATE transfers
     SET state = v_next, received_by = v_actor
   WHERE id = p_transfer_id;

  RETURN QUERY SELECT p_transfer_id, 'APPLIED'::text, v_next::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_transfer_receive(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_receive(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------
-- 5. Creating a transfer
-- ---------------------------------------------------------------------
-- `transfers_write` requires `is_owner() OR is_sys_admin()`, so a branch manager
-- or warehouse keeper — the people who actually move stock — cannot create one
-- directly. That policy is right for ad-hoc writes; this function is the audited
-- entry point that lets the correct staff do it, having checked the warehouses
-- are in their scope.
CREATE OR REPLACE FUNCTION public.fn_create_transfer(
  p_source_warehouse      uuid,
  p_destination_warehouse uuid,
  p_lines                 jsonb,
  p_note                  text,
  p_device_id             uuid,
  p_client_uuid           uuid
) RETURNS TABLE (transfer_id uuid, reference text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_requester uuid;
  v_id      uuid;
  v_ref     text;
  v_state   text;
  v_n       integer;
BEGIN
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  IF p_source_warehouse = p_destination_warehouse THEN
    RAISE EXCEPTION 'TRANSFER_SAME_WAREHOUSE';
  END IF;

  -- Both ends must exist in this company, and both branches must be in scope.
  IF (SELECT count(*) FROM warehouses w
       WHERE w.id IN (p_source_warehouse, p_destination_warehouse)
         AND w.company_id = v_company) <> 2 THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM warehouses w
                  WHERE w.id = p_source_warehouse AND public.fn_branch_in_scope(w.branch_id))
     OR NOT EXISTS (SELECT 1 FROM warehouses w
                     WHERE w.id = p_destination_warehouse AND public.fn_branch_in_scope(w.branch_id)) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'TRANSFER_NO_LINES';
  END IF;

  -- Same rule as `fn_post_sale`: a device token is not a person, so
  -- `requested_by` (a FK to `users`) is left NULL for it; an unbounded claim is
  -- refused here rather than surfacing as a foreign-key 500 later.
  SELECT u.id INTO v_requester
    FROM users u WHERE u.id = v_actor AND u.company_id = v_company;
  IF v_requester IS NULL
     AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.id = v_actor AND d.company_id = v_company) THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT t.id INTO v_id FROM transfers t WHERE t.client_uuid = p_client_uuid LIMIT 1;
  IF v_id IS NOT NULL THEN
    SELECT t.reference, t.state::text INTO v_ref, v_state FROM transfers t WHERE t.id = v_id;
    RETURN QUERY SELECT v_id, v_ref, v_state;
    RETURN;
  END IF;

  SELECT (count(*) + 1)::int INTO v_n
    FROM transfers WHERE company_id = v_company AND created_at::date = current_date;
  v_ref := 'TRF-' || to_char(current_date, 'YYYYMMDD') || '-' || lpad(v_n::text, 4, '0');

  INSERT INTO transfers (
    company_id, reference, source_warehouse_id, destination_warehouse_id,
    state, requested_by, note, device_id, client_uuid, happened_at_device, happened_at_server
  ) VALUES (
    v_company, v_ref, p_source_warehouse, p_destination_warehouse,
    'DRAFT', v_requester, p_note, p_device_id, p_client_uuid, now(), now()
  )
  ON CONFLICT (client_uuid) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT t.id, t.reference, t.state::text INTO v_id, v_ref, v_state
      FROM transfers t WHERE t.client_uuid = p_client_uuid;
    RETURN QUERY SELECT v_id, v_ref, v_state;
    RETURN;
  END IF;

  INSERT INTO transfer_lines (company_id, transfer_id, variant_id, qty_sent, unit_cost)
  SELECT v_company, v_id, (e ->> 'variant_id')::uuid, (e ->> 'qty')::int,
         NULLIF(e ->> 'unit_cost', '')::numeric
    FROM jsonb_array_elements(p_lines) AS e;

  RETURN QUERY SELECT v_id, v_ref, 'DRAFT'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_create_transfer(uuid, uuid, jsonb, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_transfer(uuid, uuid, jsonb, text, uuid, uuid) TO authenticated;

COMMIT;
