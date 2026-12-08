-- =====================================================================
-- 0029 — store pickup (Phase 6)
-- =====================================================================
--
-- ## What changes
--
-- An online order used to have one way to reach the customer: a courier. Pickup
-- adds the other: the customer collects it from a branch.
--
-- ## Why a new terminal state and not `DELIVERED`
--
-- `PICKED_UP` is a distinct state because the two mean different things
-- operationally: `DELIVERED` means stock left the building on a van (with tracking,
-- with a courier to chase), `PICKED_UP` means the customer walked in. Reporting,
-- and the returns window, may treat them differently later, and collapsing them now
-- would make that a data migration instead of a code change.
--
-- Stock behaves identically in both: the reservation is converted to an
-- `inventory_movements` row exactly once.
--
-- ## Migration safety
--
-- `fulfillment_type` defaults to `DELIVERY`, so every existing row keeps its
-- meaning. `pickup_branch_id` is nullable and constrained to be present exactly
-- when the type is `PICKUP` — a PICKUP order with no branch is not a thing anyone
-- can act on.
--
-- ## The create signature
--
-- Two parameters are appended **with defaults**, and the old 6-argument function is
-- dropped first so no overload remains. Every existing caller keeps working
-- unchanged; the API passes the new values only when it has them.
--
-- ---------------------------------------------------------------------
-- Contents
--   ALTER online_orders              — fulfillment_type, pickup_branch_id
--   online_order_state               — add PICKED_UP
--   fn_create_online_order(...)      — recreated with the two new parameters
--   fn_pickup_online_order(uuid, uuid)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. Schema
-- ---------------------------------------------------------------------
ALTER TABLE online_orders
  ADD COLUMN IF NOT EXISTS fulfillment_type text NOT NULL DEFAULT 'DELIVERY';

ALTER TABLE online_orders
  ADD COLUMN IF NOT EXISTS pickup_branch_id uuid REFERENCES branches(id);

ALTER TABLE online_orders
  DROP CONSTRAINT IF EXISTS online_orders_fulfillment_type_check;
ALTER TABLE online_orders
  ADD CONSTRAINT online_orders_fulfillment_type_check
  CHECK (fulfillment_type IN ('DELIVERY', 'PICKUP'));

-- Required exactly when PICKUP.
ALTER TABLE online_orders
  DROP CONSTRAINT IF EXISTS online_orders_pickup_branch_required;
ALTER TABLE online_orders
  ADD CONSTRAINT online_orders_pickup_branch_required
  CHECK ((fulfillment_type = 'PICKUP') = (pickup_branch_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS online_orders_pickup_idx
  ON online_orders (pickup_branch_id) WHERE fulfillment_type = 'PICKUP';

-- The new terminal state. `ALTER TYPE ... ADD VALUE` cannot run inside a
-- transaction block on older PostgreSQL, so the value is added by the NEXT
-- migration file (0030_online_order_pickup_state.sql), which the runner commits
-- before this file runs. It was missing entirely at one point, which left
-- `online_order_state` without `PICKED_UP` while `trg_online_order_state_guard`
-- and `fn_pickup_online_order` below both name it — so the guard failed to
-- *parse* on every UPDATE of `online_orders`, not only on a pickup.
-- ---------------------------------------------------------------------
-- 2. The state machine
-- ---------------------------------------------------------------------
-- CONFIRMED -> PICKED_UP is legal; everything else keeps its Phase-5 shape.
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
    OR (OLD.state = 'CONFIRMED' AND NEW.state IN ('SHIPPED', 'PICKED_UP', 'CANCELLED'))
    OR (OLD.state = 'SHIPPED'   AND NEW.state IN ('DELIVERED', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->%', OLD.state, NEW.state;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_online_order_terminal_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF OLD.state IN ('DELIVERED', 'CANCELLED', 'PICKED_UP') AND NEW.state <> OLD.state THEN
    RAISE EXCEPTION 'ORDER_TERMINAL:%', OLD.state;
  END IF;
  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------
-- 3. fn_create_online_order — recreated with fulfillment
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid);

CREATE OR REPLACE FUNCTION public.fn_create_online_order(
  p_branch_id         uuid,
  p_customer_id       uuid,
  p_lines             jsonb,
  p_source            text,
  p_client_uuid       uuid,
  p_company_id        uuid DEFAULT NULL,
  p_fulfillment_type  text DEFAULT 'DELIVERY',
  p_pickup_branch_id  uuid DEFAULT NULL
) RETURNS TABLE (order_id uuid, status text, order_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company  uuid;
  v_guc_company uuid := nullif(current_setting('app.storefront_company_id', true), '')::uuid;
  v_jwt_company uuid := public.fn_claim_company();
  v_existing uuid;
  v_order    uuid;
  v_number   text;
  v_warehouse uuid;
  v_line     record;
  v_line_id  uuid;
  v_type     text := upper(coalesce(p_fulfillment_type, 'DELIVERY'));
BEGIN
  -- (1) tenant: the GUC (storefront) first, then the JWT (staff).
  v_company := coalesce(v_guc_company, v_jwt_company);
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;
  IF p_company_id IS NOT NULL AND p_company_id <> v_company THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (2) the selling branch must belong to that tenant...
  IF NOT EXISTS (
    SELECT 1 FROM branches b WHERE b.id = p_branch_id AND b.company_id = v_company
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (3) ...and, for staff, be in their scope.
  IF v_guc_company IS NULL AND NOT public.fn_branch_in_scope(p_branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (4) fulfillment. A PICKUP order must name a branch in the SAME tenant, and for
  -- staff that branch must also be in their scope: you cannot promise a customer a
  -- counter you have no authority over.
  IF v_type NOT IN ('DELIVERY', 'PICKUP') THEN
    RAISE EXCEPTION 'ORDER_FULFILLMENT_INVALID:%', v_type;
  END IF;
  IF v_type = 'PICKUP' THEN
    IF p_pickup_branch_id IS NULL THEN
      RAISE EXCEPTION 'ORDER_PICKUP_BRANCH_REQUIRED';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM branches b WHERE b.id = p_pickup_branch_id AND b.company_id = v_company
    ) THEN
      RAISE EXCEPTION 'SCOPE_VIOLATION';
    END IF;
    IF v_guc_company IS NULL AND NOT public.fn_branch_in_scope(p_pickup_branch_id) THEN
      RAISE EXCEPTION 'SCOPE_VIOLATION';
    END IF;
  ELSIF p_pickup_branch_id IS NOT NULL THEN
    RAISE EXCEPTION 'ORDER_PICKUP_BRANCH_UNEXPECTED';
  END IF;

  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'ORDER_NO_LINES';
  END IF;

  -- (5) idempotency before any write.
  SELECT o.id INTO v_existing FROM online_orders o WHERE o.client_uuid = p_client_uuid LIMIT 1;
  IF v_existing IS NOT NULL THEN
    SELECT o.order_number INTO v_number FROM online_orders o WHERE o.id = v_existing;
    RETURN QUERY SELECT v_existing, 'ALREADY_APPLIED'::text, v_number;
    RETURN;
  END IF;

  -- (6) the warehouse the reservation is held in: the branch's own, preferring one
  -- that stocks the first variant.
  SELECT w.id INTO v_warehouse
    FROM warehouses w
   WHERE w.branch_id = p_branch_id AND w.company_id = v_company
     AND public.fn_on_hand((p_lines -> 0 ->> 'variant_id')::uuid, w.id) > 0
   ORDER BY w.code LIMIT 1;
  IF v_warehouse IS NULL THEN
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
    subtotal, shipping, total, happened_at_device, happened_at_server, client_uuid,
    fulfillment_type, pickup_branch_id
  ) VALUES (
    v_company, p_branch_id, p_customer_id, 'PENDING', v_number,
    0, 0, 0, now(), now(), p_client_uuid,
    v_type, p_pickup_branch_id
  ) RETURNING id INTO v_order;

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

    INSERT INTO online_order_reservations
      (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty, expires_at)
    VALUES (v_company, v_order, v_line_id, v_warehouse, v_line.variant_id,
            v_line.qty, now() + interval '24 hours');
  END LOOP;

  RETURN QUERY SELECT v_order, 'PENDING'::text, v_number;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_create_online_order(uuid, uuid, jsonb, text, uuid, uuid, text, uuid) TO anon;

-- ---------------------------------------------------------------------
-- 4. fn_pickup_online_order
-- ---------------------------------------------------------------------
-- CONFIRMED -> PICKED_UP, converting the reservation to a ledger movement exactly
-- once — the same conversion `fn_deliver_online_order` performs, which is why the
-- two share their guards rather than their code being copied loosely.
--
-- The caller must be able to act on the PICKUP BRANCH, not merely the selling
-- branch: the person handing over the goods is standing at the counter.
CREATE OR REPLACE FUNCTION public.fn_pickup_online_order(
  p_order_id    uuid,
  p_client_uuid uuid DEFAULT NULL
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

  IF v_order.fulfillment_type <> 'PICKUP' THEN
    RAISE EXCEPTION 'ORDER_NOT_FOR_PICKUP:%', v_order.fulfillment_type;
  END IF;

  -- Authority follows the counter, falling back to the selling branch if a
  -- pre-0029 row somehow has no pickup branch (the CHECK makes that impossible for
  -- new rows, but the expression must still be total).
  IF NOT public.fn_branch_in_scope(coalesce(v_order.pickup_branch_id, v_order.branch_id)) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  IF v_order.state = 'PICKED_UP' THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;
  IF v_order.state <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'ORDER_ILLEGAL_TRANSITION:%->PICKED_UP', v_order.state;
  END IF;

  SELECT count(*)::int INTO v_already
    FROM inventory_movements m
   WHERE m.source_entity = 'online_order' AND m.source_id = p_order_id;
  IF v_already > 0 THEN
    RETURN QUERY SELECT p_order_id, 'ALREADY_APPLIED'::text, v_order.state::text;
    RETURN;
  END IF;

  -- The goods left the shelf: one movement per reserved line, negative.
  INSERT INTO inventory_movements (
    company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id,
    client_uuid, occurred_at
  )
  SELECT v_company, r.warehouse_id, r.variant_id, -r.reserved_qty,
         'ORDER_DELIVERED'::inventory_movement_reason, 'online_order', p_order_id,
         gen_random_uuid(), now()
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0;

  -- Consume the promise so the reserved total returns to zero.
  INSERT INTO online_order_reservations (
    company_id, order_id, order_line_id, warehouse_id, variant_id,
    reserved_qty, reservation_of, expires_at
  )
  SELECT v_company, r.order_id, r.order_line_id, r.warehouse_id, r.variant_id,
         -r.reserved_qty, r.id, now()
    FROM online_order_reservations r
   WHERE r.order_id = p_order_id AND r.reserved_qty > 0;

  UPDATE online_orders SET state = 'PICKED_UP', happened_at_server = now()
   WHERE id = p_order_id;

  RETURN QUERY SELECT p_order_id, 'APPLIED'::text, 'PICKED_UP'::text;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_pickup_online_order(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_pickup_online_order(uuid, uuid) TO authenticated;
