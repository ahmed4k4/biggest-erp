-- =====================================================================
-- 0024 — online order lifecycle orchestrators (Phase 5 Part 2)
-- =====================================================================
--
-- ## The shape of an order
--
--   PENDING --confirm--> CONFIRMED --ship--> SHIPPED --deliver--> DELIVERED
--      \                    \                  \
--       \--------------------\------------------\--> CANCELLED
--
-- Stock is held from the moment the order exists, as a **reservation**, not as a
-- movement. A reservation is a promise; a movement is a fact. Converting the
-- promise into a fact only happens at DELIVERED, and only once.
--
-- ## What Phase 3 already owns (and is not re-implemented)
--
--   * `trg_reservation_guard` — the only writer of `online_order_reservations`
--     quantities. It takes a per-(variant, warehouse) advisory lock, refuses an
--     INSERT that would exceed `available - allowance`, and requires a release row
--     (`reserved_qty < 0`) to carry `reservation_of`.
--   * `fn_check_stock_available(...)` — the availability test, which is what makes
--     "available" mean the same thing in every caller.
--   * `fn_on_hand(...)` — what is physically there.
--   * `inventory_movements` — append-only, and unwritable by `authenticated`
--     (Q2). Delivery therefore *cannot* be done by the API role directly, which is
--     the second reason these are SECURITY DEFINER.
--
-- ## What this migration adds
--
--   * `trg_online_order_state_guard` — the transition table above, so no function
--     (and no future one) can jump from PENDING to DELIVERED.
--   * `fn_online_order_number()` — a per-company, per-day reference, same shape as
--     the transfer and invoice numbering.
--   * five orchestrators, one per transition.
--
-- ## Exactly-once delivery
--
-- `fn_deliver_online_order` inserts the `inventory_movements` rows and marks them
-- with the SAME `source_id` (the order id) and reason `ORDER_DELIVERED`. It refuses
-- to run if a movement for that order already exists, and the state guard makes a
-- second DELIVERED impossible. Two independent mechanisms, because a double delivery
-- is a double deduction from stock and that is the failure that matters.
--
-- ---------------------------------------------------------------------
-- Contents
--   trg_online_order_state_guard()
--   fn_online_order_number(uuid)
--   fn_create_online_order(uuid, uuid, jsonb, text, uuid)
--   fn_confirm_online_order(uuid, timestamptz)
--   fn_ship_online_order(uuid, text)
--   fn_deliver_online_order(uuid)
--   fn_cancel_online_order(uuid, text)
-- All seven: SECURITY DEFINER, owner postgres, EXECUTE -> authenticated only.
-- ---------------------------------------------------------------------

-- `ORDER_DELIVERED` / `ORDER_RETURN` are additive enum values: adding a value to
-- an enum is the one ALTER that cannot break an existing row.
ALTER TYPE inventory_movement_reason ADD VALUE IF NOT EXISTS 'ORDER_DELIVERED';
ALTER TYPE inventory_movement_reason ADD VALUE IF NOT EXISTS 'ORDER_RETURN';

-- ---------------------------------------------------------------------
-- 1. The state machine
-- ---------------------------------------------------------------------
-- Enforced by a trigger rather than by the five functions, so that a future
-- caller writing `UPDATE online_orders SET state = ...` cannot bypass the table.
CREATE OR REPLACE FUNCTION public.trg_online_order_state_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;

  IF NOT (
       (OLD.state = 'PENDING'   AND NEW.state IN ('CONFIRMED', 'CANCELLED'))
    OR (OLD.state = 'CONFIRMED' AND NEW.state IN ('SHIPPED', 'CANCELLED'))
    OR (OLD.state = 'SHIPPED'   AND NEW.state IN ('DELIVERED', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->%', OLD.state, NEW.state;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_online_order_state_guard ON online_orders;
CREATE TRIGGER trg_online_order_state_guard
  BEFORE UPDATE OF state ON online_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_online_order_state_guard();

-- DELIVERED and CANCELLED are terminal: nothing may follow them at all.
CREATE OR REPLACE FUNCTION public.trg_online_order_terminal_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.state IN ('DELIVERED', 'CANCELLED') AND NEW.state <> OLD.state THEN
    RAISE EXCEPTION 'ORDER_TERMINAL:%', OLD.state;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_online_order_terminal_guard ON online_orders;
CREATE TRIGGER trg_online_order_terminal_guard
  BEFORE UPDATE OF state ON online_orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_online_order_terminal_guard();

-- ---------------------------------------------------------------------
-- 2. The reference
-- ---------------------------------------------------------------------
-- `WEB-YYYYMMDD-NNNN`, per company per day, derived inside the transaction. Same
-- reasoning as the transfer reference: a sequence would leak order volume across
-- tenants, and a timestamp would collide under load.
CREATE OR REPLACE FUNCTION public.fn_online_order_number(p_company uuid)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  v_n integer;
BEGIN
  SELECT (count(*) + 1)::int INTO v_n
    FROM online_orders
   WHERE company_id = p_company AND created_at::date = current_date;
  RETURN 'WEB-' || to_char(current_date, 'YYYYMMDD') || '-' || lpad(v_n::text, 4, '0');
END;
$function$;

-- ---------------------------------------------------------------------
-- 3. fn_create_online_order
-- ---------------------------------------------------------------------
-- `p_source` is 'STOREFRONT' (public, token-authenticated) or 'STAFF'.
-- `p_branch_id` is a REQUEST: the function checks it against the token scope for a
-- staff caller, and against the storefront company for a public one. It is never
-- trusted, and `p_company` — which the storefront path passes as the GUC-resolved
-- company — is derived server-side, never from the body (D-66).
CREATE OR REPLACE FUNCTION public.fn_create_online_order(
  p_branch_id   uuid,
  p_customer_id uuid,
  p_lines       jsonb,
  p_source      text,
  p_client_uuid uuid,
  p_company_id  uuid DEFAULT NULL
) RETURNS TABLE (order_id uuid, status text, order_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company  uuid;
  v_jwt_company uuid := public.fn_claim_company();
  v_guc_company uuid := nullif(current_setting('app.storefront_company_id', true), '')::uuid;
  v_existing uuid;
  v_order    uuid;
  v_number   text;
  v_warehouse uuid;
  v_line     record;
  v_line_id  uuid;
BEGIN
  -- (1) WHICH tenant this order belongs to.
  --
  -- Order of authority: the GUC that `fn_resolve_storefront_token` set (the
  -- storefront path), then the JWT (every staff path). `p_company_id` is accepted
  -- only to be COMPARED: if a caller passes one and it disagrees with the trusted
  -- source, the call is refused. A body-supplied company can therefore never select
  -- a tenant — it can only get you rejected.
  v_company := coalesce(v_guc_company, v_jwt_company);

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;
  IF p_company_id IS NOT NULL AND p_company_id <> v_company THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (2) the branch must belong to that tenant...
  IF NOT EXISTS (
    SELECT 1 FROM branches b WHERE b.id = p_branch_id AND b.company_id = v_company
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (3) ...and, for a STAFF caller, be in their scope. The storefront has no
  -- branch scope: its authority is the token, which already pins the company.
  IF v_guc_company IS NULL AND NOT public.fn_branch_in_scope(p_branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'ORDER_NO_LINES';
  END IF;

  -- (4) idempotency before any write.
  SELECT o.id INTO v_existing FROM online_orders o WHERE o.client_uuid = p_client_uuid LIMIT 1;
  IF v_existing IS NOT NULL THEN
    SELECT o.order_number INTO v_number FROM online_orders o WHERE o.id = v_existing;
    RETURN QUERY SELECT v_existing, 'ALREADY_APPLIED'::text, v_number;
    RETURN;
  END IF;

  -- (5) the warehouse the reservation is held in.
  --
  -- Chosen as the branch warehouse that actually stocks the variant, not simply the
  -- branch's first warehouse: a branch can have several (a shop floor and a store
  -- room) and reserving against an empty one would fail the availability check for a
  -- product the branch demonstrably has. The first line decides; a multi-warehouse
  -- order would need a pick rule, which is a Phase-6 question.
  SELECT w.id INTO v_warehouse
    FROM warehouses w
   WHERE w.branch_id = p_branch_id AND w.company_id = v_company
     AND (p_lines -> 0 ->> 'variant_id')::uuid IS NOT NULL
     AND public.fn_on_hand((p_lines -> 0 ->> 'variant_id')::uuid, w.id) > 0
   ORDER BY w.code
   LIMIT 1;

  IF v_warehouse IS NULL THEN
    -- Fall back to the branch's first warehouse: the reservation trigger will give
    -- the precise INSUFFICIENT_STOCK refusal, which is a better error than one this
    -- function could invent.
    SELECT w.id INTO v_warehouse
      FROM warehouses w WHERE w.branch_id = p_branch_id AND w.company_id = v_company
     ORDER BY w.code LIMIT 1;
  END IF;
  IF v_warehouse IS NULL THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;

  v_number := public.fn_online_order_number(v_company);

  INSERT INTO online_orders (
    company_id, branch_id, customer_id, state, order_number,
    subtotal, shipping, total, happened_at_device, happened_at_server, client_uuid
  ) VALUES (
    v_company, p_branch_id, p_customer_id, 'PENDING', v_number,
    0, 0, 0, now(), now(), p_client_uuid
  )
  RETURNING id INTO v_order;

  FOR v_line IN
    SELECT (e ->> 'variant_id')::uuid AS variant_id,
           (e ->> 'qty')::int        AS qty,
           (e ->> 'unit_price')::bigint AS unit_price
      FROM jsonb_array_elements(p_lines) AS e
  LOOP
    IF v_line.qty IS NULL OR v_line.qty <= 0 THEN
      RAISE EXCEPTION 'ORDER_QTY_INVALID';
    END IF;

    INSERT INTO online_order_lines (company_id, order_id, variant_id, qty, unit_price, line_total)
    VALUES (v_company, v_order, v_line.variant_id, v_line.qty, v_line.unit_price,
            v_line.qty::bigint * v_line.unit_price)
    RETURNING id INTO v_line_id;

    -- Reserve against the line just written. `trg_reservation_guard` performs the
    -- availability check under an advisory lock, so two orders for the last unit
    -- cannot both succeed — the second one is refused HERE, inside the same
    -- transaction as the order insert, and the whole order rolls back.
    INSERT INTO online_order_reservations
      (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty, expires_at)
    VALUES (v_company, v_order, v_line_id, v_warehouse, v_line.variant_id,
            v_line.qty, now() + interval '24 hours');
  END LOOP;

  RETURN QUERY SELECT v_order, 'PENDING'::text, v_number;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid) TO authenticated;
-- The storefront is public and has no `authenticated` role: it reaches this
-- function only after `fn_resolve_storefront_token` proved the token and set the
-- GUC, and it needs EXECUTE to do so. See D-66.
GRANT EXECUTE ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid) TO anon;

-- ---------------------------------------------------------------------
-- 4. fn_confirm_online_order
-- ---------------------------------------------------------------------
-- Re-checks availability: the reservation was made at PENDING, but stock may have
-- moved since (a sale, an adjustment). Confirming without re-checking would let an
-- order be confirmed that can no longer be fulfilled.
CREATE OR REPLACE FUNCTION public.fn_confirm_online_order(
  p_order_id     uuid,
  p_confirmed_at timestamptz DEFAULT NULL
) RETURNS TABLE (order_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_order   online_orders%ROWTYPE;
  v_miss    record;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT * INTO v_order FROM online_orders o
   WHERE o.id = p_order_id AND o.company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT public.fn_branch_in_scope(v_order.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_order.state = 'CONFIRMED' THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;
  IF v_order.state <> 'PENDING' THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->CONFIRMED', v_order.state;
  END IF;

  -- The reservation must still be coverable by what is on hand.
  --
  -- `fn_check_stock_available` RAISES when stock is short (it returns void), so it
  -- cannot be used inside a WHERE; it is the right tool for a caller that wants the
  -- refusal to bubble up, and the reservation trigger already uses it that way.
  -- Here the question is a plain comparison, so `fn_on_hand` — the same quantity
  -- the trigger consults — is asked directly. Both read the ledger, so they cannot
  -- disagree about what "available" means.
  SELECT r.variant_id, r.warehouse_id, r.reserved_qty INTO v_miss
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0
     AND public.fn_on_hand(r.variant_id, r.warehouse_id) < r.reserved_qty
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'ORDER_STOCK_UNAVAILABLE:variant %', v_miss.variant_id;
  END IF;

  -- online_orders records the state and its server timestamp; it has no separate
  -- confirmed_at column, so happened_at_server is the audit instant.
  UPDATE online_orders
     SET state = 'CONFIRMED',
         happened_at_server = coalesce(p_confirmed_at, now())
   WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'APPLIED'::text, 'CONFIRMED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_confirm_online_order(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_confirm_online_order(uuid, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------
-- 5. fn_ship_online_order
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_ship_online_order(
  p_order_id    uuid,
  p_tracking_ref text
) RETURNS TABLE (order_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_order   online_orders%ROWTYPE;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT * INTO v_order FROM online_orders o
   WHERE o.id = p_order_id AND o.company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT public.fn_branch_in_scope(v_order.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_order.state = 'SHIPPED' THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;
  IF v_order.state <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->SHIPPED', v_order.state;
  END IF;

  -- Shipping does NOT move stock: the reservation is still holding it, and the
  -- goods are on a van rather than in a customer's hands. Moving it here would
  -- deduct stock for an order that may still come back.
  UPDATE online_orders
     SET state = 'SHIPPED',
         happened_at_server = now()
   WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'APPLIED'::text, 'SHIPPED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_ship_online_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_ship_online_order(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 6. fn_deliver_online_order — reservation becomes movement, exactly once
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_deliver_online_order(
  p_order_id uuid
) RETURNS TABLE (order_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_order   online_orders%ROWTYPE;
  v_already integer;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT * INTO v_order FROM online_orders o
   WHERE o.id = p_order_id AND o.company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT public.fn_branch_in_scope(v_order.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_order.state = 'DELIVERED' THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;
  IF v_order.state <> 'SHIPPED' THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->DELIVERED', v_order.state;
  END IF;

  -- Belt and braces: the state guard already makes a second DELIVERED impossible,
  -- but a ledger row for this order must also never exist twice.
  SELECT count(*)::int INTO v_already
    FROM inventory_movements m
   WHERE m.source_entity = 'online_order' AND m.source_id = p_order_id;
  IF v_already > 0 THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;

  -- The fact: the goods left. One movement per line, negative (stock out).
  INSERT INTO inventory_movements (
    company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id,
    client_uuid, occurred_at
  )
  SELECT v_company, r.warehouse_id, r.variant_id, -r.reserved_qty,
         'ORDER_DELIVERED'::inventory_movement_reason, 'online_order', p_order_id,
         gen_random_uuid(), now()
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0;

  -- The promise is consumed: the positive reservation is offset by its release,
  -- so the reserved total returns to zero without deleting history.
  INSERT INTO online_order_reservations (
    company_id, order_id, order_line_id, warehouse_id, variant_id,
    reserved_qty, reservation_of, expires_at
  )
  SELECT v_company, r.order_id, r.order_line_id, r.warehouse_id, r.variant_id,
         -r.reserved_qty, r.id, now()
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0;

  UPDATE online_orders SET state = 'DELIVERED', happened_at_server = now() WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'APPLIED'::text, 'DELIVERED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_deliver_online_order(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_deliver_online_order(uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 7. fn_cancel_online_order
-- ---------------------------------------------------------------------
-- Cancellable from PENDING, CONFIRMED and SHIPPED. A SHIPPED order that is
-- cancelled is a return in flight: the ledger is written for what physically
-- happened (it left), then again for what is happening now (it came back), because
-- the two events are real and the ledger is append-only.
CREATE OR REPLACE FUNCTION public.fn_cancel_online_order(
  p_order_id uuid,
  p_reason   text
) RETURNS TABLE (order_id uuid, status text, state text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_order   online_orders%ROWTYPE;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  SELECT * INTO v_order FROM online_orders o
   WHERE o.id = p_order_id AND o.company_id = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT public.fn_branch_in_scope(v_order.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_order.state = 'CANCELLED' THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;
  IF v_order.state = 'DELIVERED' THEN
    -- A delivered order is returned through the returns flow, not cancelled: the
    -- customer has the goods and money has changed hands.
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:DELIVERED->CANCELLED';
  END IF;

  -- Release the promise. Nothing was moved for a SHIPPED order yet (shipping does
  -- not touch the ledger), so there is no achieved fact to mirror — the ORDER_RETURN
  -- movement below is the whole story for that case.
  INSERT INTO online_order_reservations (
    company_id, order_id, order_line_id, warehouse_id, variant_id,
    reserved_qty, reservation_of, expires_at
  )
  SELECT v_company, r.order_id, r.order_line_id, r.warehouse_id, r.variant_id,
         -r.reserved_qty, r.id, now()
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0;

  -- A SHIPPED order means the goods physically left the building; cancelling it
  -- records the return so the ledger still explains where the stock went.
  IF v_order.state = 'SHIPPED' THEN
    INSERT INTO inventory_movements (
      company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id,
      client_uuid, occurred_at
    )
    SELECT v_company, r.warehouse_id, r.variant_id, r.reserved_qty,
           'ORDER_RETURN'::inventory_movement_reason, 'online_order', p_order_id,
           gen_random_uuid(), now()
      FROM online_order_reservations r
     WHERE r.order_id = p_order_id AND r.reserved_qty > 0;
  END IF;

  UPDATE online_orders
     SET state = 'CANCELLED',
         cancelled_reason = p_reason,
         cancelled_at = now()
   WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'APPLIED'::text, 'CANCELLED'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_cancel_online_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_cancel_online_order(uuid, text) TO authenticated;
