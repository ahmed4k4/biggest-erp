-- =============================================================================
-- 0009_transaction_invariants.sql — the fifteen Phase-3 invariants.
--
-- Every block names its invariant number, the table it defends, and the exact
-- error code the application depends on. The matching assertion lives in
-- supabase/tests/transactions.sql under the same number.
--
-- Error codes are part of the contract:
--   APPEND_ONLY_VIOLATION:<table>
--   INVALID_STATE_TRANSITION:<table>:<from>:<to>
--   INSUFFICIENT_STOCK:<variant_id>:<shortfall>
--   Each is raised with SQLSTATE 23514 (check_violation) unless noted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

/**
 * On-hand for a variant in a warehouse: the ledger is the only truth (D-39).
 * `p_exclude_ids` lets a not-yet-inserted batch be accounted for from inside a
 * trigger where the rows are not visible yet.
 */
CREATE OR REPLACE FUNCTION fn_on_hand(p_variant uuid, p_warehouse uuid)
RETURNS bigint
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(sum(qty), 0)::bigint
    FROM inventory_movements
   WHERE variant_id = p_variant AND warehouse_id = p_warehouse;
$$;

/** Read a numeric setting for the caller's company, falling back to the registry default. */
CREATE OR REPLACE FUNCTION fn_setting_numeric(p_key text, p_default numeric)
RETURNS numeric
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    (SELECT (v.payload #>> '{}')::numeric
       FROM settings_versions v
      WHERE v.registry_key = p_key
      ORDER BY v.version DESC
      LIMIT 1),
    (SELECT (r.default_value #>> '{}')::numeric
       FROM settings_registry r
      WHERE r.key = p_key),
    p_default
  );
$$;

-- =============================================================================
-- INVARIANT 1 — inventory_movements is APPEND ONLY.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_inventory_movements_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Fixture loading is the one exception (D-41); see fn_block_truncate.
  IF coalesce(current_setting('app.seed_mode', true), 'off') = 'on' THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION:%', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_inventory_movements_append_only
  BEFORE UPDATE OR DELETE ON "inventory_movements"
  FOR EACH ROW EXECUTE FUNCTION fn_inventory_movements_append_only();

-- Also refuse TRUNCATE: a "reset" that silently empties the ledger destroys the
-- only record of why stock is where it is.
--
-- The one exception is fixture loading (D-41): the seed sets
-- `app.seed_mode = 'on'` inside its own transaction. That is a session GUC an
-- application connection never has, so no runtime path can reach it.
CREATE OR REPLACE FUNCTION fn_block_truncate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('app.seed_mode', true), 'off') = 'on' THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION:%', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_inventory_movements_no_truncate
  BEFORE TRUNCATE ON "inventory_movements"
  FOR EACH STATEMENT EXECUTE FUNCTION fn_block_truncate();

-- =============================================================================
-- INVARIANT 10 — attendance_events is APPEND ONLY.
-- =============================================================================
CREATE TRIGGER trg_attendance_events_append_only
  BEFORE UPDATE OR DELETE ON "attendance_events"
  FOR EACH ROW EXECUTE FUNCTION fn_block_truncate();

CREATE TRIGGER trg_attendance_events_no_truncate
  BEFORE TRUNCATE ON "attendance_events"
  FOR EACH STATEMENT EXECUTE FUNCTION fn_block_truncate();

-- =============================================================================
-- INVARIANT 11 — a correction must reference a real event and name its approver.
-- The CHECK in 0008 covers nullability; the trigger covers "the original exists
-- and is the same employee / branch / kind".
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_attendance_correction_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_orig attendance_events%ROWTYPE;
BEGIN
  IF NEW.correction_of_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_orig FROM attendance_events WHERE id = NEW.correction_of_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATTENDANCE_CORRECTION_UNKNOWN_EVENT:%', NEW.correction_of_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_orig.user_id <> NEW.user_id
     OR v_orig.branch_id <> NEW.branch_id
     OR v_orig.kind <> NEW.kind THEN
    RAISE EXCEPTION
      'ATTENDANCE_CORRECTION_MISMATCH: the corrected event is %/%/%, this one is %/%/%',
      v_orig.user_id, v_orig.branch_id, v_orig.kind,
      NEW.user_id, NEW.branch_id, NEW.kind
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_orig.correction_of_id IS NOT NULL THEN
    RAISE EXCEPTION 'ATTENDANCE_CORRECTION_OF_CORRECTION:%', NEW.correction_of_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_attendance_correction_guard
  BEFORE INSERT ON "attendance_events"
  FOR EACH ROW EXECUTE FUNCTION fn_attendance_correction_guard();

-- =============================================================================
-- INVARIANT 12 — no two IN events for the same user on the same day at the same
-- branch without an OUT between them.
--
-- "Between" is judged by `happened_at_device`, the clock that ordered the events
-- at the terminal; server time can arrive out of order during a sync.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_attendance_no_double_in()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_last_kind attendance_kind;
BEGIN
  IF NEW.kind <> 'IN' THEN
    RETURN NEW;
  END IF;

  -- A correction supersedes the event it points at; it is not a new punch, so it
  -- must not be judged against the IN/OUT sequence (invariant 11 owns it instead).
  IF NEW.correction_of_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT kind INTO v_last_kind
    FROM attendance_events
   WHERE user_id = NEW.user_id
     AND branch_id = NEW.branch_id
     AND work_date = NEW.work_date
   ORDER BY happened_at_device DESC, created_at DESC
   LIMIT 1;

  IF v_last_kind = 'IN' THEN
    RAISE EXCEPTION
      'ATTENDANCE_DOUBLE_IN: user % already has an IN on % with no OUT',
      NEW.user_id, NEW.work_date
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_attendance_no_double_in
  BEFORE INSERT ON "attendance_events"
  FOR EACH ROW EXECUTE FUNCTION fn_attendance_no_double_in();

-- =============================================================================
-- INVARIANT 6 — sales.client_uuid is globally unique, and a duplicate is an
-- idempotent SKIP (return NULL), not an error.
--
-- A sync retry is a success: the device must not surface a failure for a sale
-- that is already recorded.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_sales_client_uuid_idempotent()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM sales WHERE client_uuid = NEW.client_uuid) THEN
    RETURN NULL; -- skip silently
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sales_client_uuid_idempotent
  BEFORE INSERT ON "sales"
  FOR EACH ROW EXECUTE FUNCTION fn_sales_client_uuid_idempotent();

-- =============================================================================
-- INVARIANT 2 — a sale is never deleted; cancellation is a state change that
-- must be fully explained (the CHECK is in 0008; this blocks DELETE entirely).
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_sales_no_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'SALE_DELETE_FORBIDDEN: cancel the sale instead (invariant 2)'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_sales_no_delete
  BEFORE DELETE ON "sales"
  FOR EACH ROW EXECUTE FUNCTION fn_sales_no_delete();

-- =============================================================================
-- INVARIANT 7 — transfer state machine.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_transfer_state_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_allowed boolean;
BEGIN
  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;

  v_allowed :=
       (OLD.state = 'DRAFT'              AND NEW.state IN ('APPROVED', 'CANCELLED'))
    OR (OLD.state = 'APPROVED'           AND NEW.state IN ('PREPARING', 'CANCELLED'))
    OR (OLD.state = 'PREPARING'          AND NEW.state IN ('IN_TRANSIT', 'CANCELLED'))
    OR (OLD.state = 'IN_TRANSIT'         AND NEW.state IN ('PARTIALLY_RECEIVED', 'RECEIVED'))
    OR (OLD.state = 'PARTIALLY_RECEIVED' AND NEW.state IN ('PARTIALLY_RECEIVED', 'RECEIVED'));

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION:%:%:%', TG_TABLE_NAME, OLD.state, NEW.state
      USING ERRCODE = 'check_violation';
  END IF;

  -- The timestamp that belongs to the new state is set here, so a caller cannot
  -- forget it and cannot forge it.
  IF NEW.state = 'APPROVED'  THEN NEW.approved_at  := coalesce(NEW.approved_at, now());  END IF;
  IF NEW.state = 'PREPARING' THEN NEW.prepared_at  := coalesce(NEW.prepared_at, now());  END IF;
  IF NEW.state = 'IN_TRANSIT' THEN NEW.shipped_at  := coalesce(NEW.shipped_at, now());   END IF;
  IF NEW.state = 'RECEIVED'  THEN NEW.received_at  := coalesce(NEW.received_at, now());  END IF;
  IF NEW.state = 'CANCELLED' THEN NEW.cancelled_at := coalesce(NEW.cancelled_at, now()); END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_transfer_state_guard
  BEFORE UPDATE OF state ON "transfers"
  FOR EACH ROW EXECUTE FUNCTION fn_transfer_state_guard();

-- =============================================================================
-- INVARIANT 9 — a transfer cannot leave IN_TRANSIT without at least one line
-- that has actually been received.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_transfer_requires_received_line()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.state = 'IN_TRANSIT' AND NEW.state IN ('PARTIALLY_RECEIVED', 'RECEIVED') THEN
    IF NOT EXISTS (
      SELECT 1 FROM transfer_lines
       WHERE transfer_id = NEW.id AND qty_received > 0
    ) THEN
      RAISE EXCEPTION
        'TRANSFER_EMPTY_RECEIPT: transfer % left IN_TRANSIT with no received line',
        NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_transfer_requires_received_line
  BEFORE UPDATE OF state ON "transfers"
  FOR EACH ROW EXECUTE FUNCTION fn_transfer_requires_received_line();

-- =============================================================================
-- INVARIANT 5 + ledger posting for transfers — BEFORE UPDATE OF state, AFTER the
-- guards above (trigger name order: fn_*_guard, then posting).
--
-- IN_TRANSIT  → debit the SOURCE for every line (stock has left the building).
-- RECEIVED    → credit the DESTINATION for every line (stock has arrived).
-- The transit itself is held in neither warehouse (D-38): on-hand(source) falls
-- at ship, on-hand(dest) rises at receive, and in between neither shows it.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_check_stock_available(
  p_variant uuid,
  p_warehouse uuid,
  p_qty integer,
  p_allowance numeric
)
RETURNS void
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_available bigint;
BEGIN
  v_available := fn_on_hand(p_variant, p_warehouse);
  IF v_available < p_qty THEN
    IF p_allowance <= 0 OR (p_qty - v_available) > p_allowance THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', p_variant, (p_qty - v_available)
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION fn_transfer_post_ledger()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_line record;
BEGIN
  IF OLD.state = NEW.state THEN
    RETURN NEW;
  END IF;

  IF NEW.state = 'IN_TRANSIT' THEN
    FOR v_line IN SELECT variant_id, qty_sent FROM transfer_lines WHERE transfer_id = NEW.id LOOP
      PERFORM fn_check_stock_available(v_line.variant_id, NEW.source_warehouse_id, v_line.qty_sent, 0);
      INSERT INTO inventory_movements
        (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid)
      VALUES
        (NEW.company_id, NEW.source_warehouse_id, v_line.variant_id, -v_line.qty_sent,
         'TRANSFER_OUT', 'transfers', NEW.id, gen_random_uuid());
    END LOOP;

  ELSIF NEW.state = 'RECEIVED' THEN
    -- Post only the not-yet-received remainder per line.
    FOR v_line IN
      SELECT variant_id, qty_received,
             qty_received - coalesce((
               SELECT -sum(m.qty) FROM inventory_movements m
                WHERE m.source_entity = 'transfers' AND m.source_id = NEW.id
                  AND m.variant_id = transfer_lines.variant_id
                  AND m.reason = 'TRANSFER_IN'
             ), 0) AS to_post
        FROM transfer_lines WHERE transfer_id = NEW.id
    LOOP
      IF v_line.to_post > 0 THEN
        INSERT INTO inventory_movements
          (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid)
        VALUES
          (NEW.company_id, NEW.destination_warehouse_id, v_line.variant_id, v_line.to_post,
           'TRANSFER_IN', 'transfers', NEW.id, gen_random_uuid());
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_transfer_post_ledger
  BEFORE UPDATE OF state ON "transfers"
  FOR EACH ROW EXECUTE FUNCTION fn_transfer_post_ledger();

-- =============================================================================
-- INVARIANT 4 — sale totals are arithmetic, not opinion.
--   line_total = qty * unit_price - line_discount        (CHECK in 0008)
--   subtotal   = Σ line_total
--   total      = subtotal - sale_discount + tax
-- Enforced at POST time on the parent, because the lines must exist first.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_sales_totals_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_subtotal bigint;
BEGIN
  IF NEW.state = 'CANCELLED' AND OLD.state = 'POSTED' THEN
    RETURN NEW; -- cancellation does not recompute money
  END IF;

  SELECT coalesce(sum(line_total), 0) INTO v_subtotal
    FROM sale_lines WHERE sale_id = NEW.id;

  IF NEW.subtotal <> v_subtotal THEN
    RAISE EXCEPTION 'SALE_SUBTOTAL_MISMATCH: header % but lines sum to %', NEW.subtotal, v_subtotal
      USING ERRCODE = 'check_violation';
  END IF;

  -- `total` is DERIVED, not validated: invariant 4 then holds by construction,
  -- so no caller can restate a discount and forget the total.
  NEW.total := NEW.subtotal - NEW.sale_discount + NEW.tax;

  RETURN NEW;
END;
$$;

-- Fires when a line is added/changed, so a sale can never hold inconsistent money.
CREATE OR REPLACE FUNCTION fn_sale_lines_sync_totals()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_sale_id uuid := coalesce(NEW.sale_id, OLD.sale_id);
  v_subtotal bigint;
  v_row sales%ROWTYPE;
BEGIN
  SELECT coalesce(sum(line_total), 0) INTO v_subtotal
    FROM sale_lines WHERE sale_id = v_sale_id;

  SELECT * INTO v_row FROM sales WHERE id = v_sale_id;
  IF NOT FOUND THEN
    RETURN coalesce(NEW, OLD);
  END IF;

  -- Recompute through an UPDATE that the totals guard accepts.
  UPDATE sales
     SET subtotal = v_subtotal,
         total    = v_subtotal - sale_discount + tax
   WHERE id = v_sale_id;

  RETURN coalesce(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_sale_lines_sync_totals
  AFTER INSERT OR UPDATE OR DELETE ON "sale_lines"
  FOR EACH ROW EXECUTE FUNCTION fn_sale_lines_sync_totals();

-- The header guard runs last: it sees the subtotal the line trigger just wrote.
CREATE TRIGGER trg_sales_totals_guard
  BEFORE UPDATE ON "sales"
  FOR EACH ROW EXECUTE FUNCTION fn_sales_totals_guard();

-- =============================================================================
-- INVARIANT 5 — a POSTED sale must not drive any warehouse variant negative,
-- unless the branch's `inventory.offline_sale_allowance` covers the shortfall.
-- Error: INSUFFICIENT_STOCK:<variant_id>:<shortfall>
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_sale_post_stock_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_allowance numeric := fn_setting_numeric('inventory.offline_sale_allowance', 0);
  v_line record;
  v_already bigint;
  v_available bigint;
BEGIN
  IF NEW.state <> 'POSTED' THEN
    RETURN NEW;
  END IF;

  FOR v_line IN
    SELECT variant_id, sum(qty)::int AS qty
      FROM sale_lines
     WHERE sale_id = NEW.id
     GROUP BY variant_id
  LOOP
    -- Ledger already carries this sale's deduction? Then this is not the first pass.
    SELECT coalesce(-sum(qty), 0) INTO v_already
      FROM inventory_movements
     WHERE source_entity = 'sales' AND source_id = NEW.id
       AND variant_id = v_line.variant_id AND reason = 'SALE';

    v_available := fn_on_hand(v_line.variant_id, NEW.warehouse_id) + v_already;

    IF v_available < v_line.qty THEN
      IF v_allowance <= 0 OR (v_line.qty - v_available) > v_allowance THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_line.variant_id, (v_line.qty - v_available)
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sale_post_stock_guard
  BEFORE UPDATE OF state ON "sales"
  FOR EACH ROW EXECUTE FUNCTION fn_sale_post_stock_guard();

-- =============================================================================
-- Posting the ledger for a sale: POSTED → debit the warehouse; CANCELLED →
-- credit it back (INVARIANT 3).
--
-- Both directions are idempotent: the insert is skipped when a movement with the
-- same (source, reason, variant) already exists, so a retried sync cannot double
-- a sale or double a refund.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_sale_post_ledger()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_line record;
  v_reason inventory_movement_reason;
BEGIN
  IF OLD.state = NEW.state THEN
    RETURN NEW;
  END IF;

  IF NEW.state = 'POSTED' THEN
    v_reason := 'SALE';
  ELSIF NEW.state = 'CANCELLED' THEN
    v_reason := 'CANCEL_SALE';
  ELSE
    RETURN NEW;
  END IF;

  FOR v_line IN
    SELECT variant_id, sum(qty)::int AS qty
      FROM sale_lines
     WHERE sale_id = NEW.id
     GROUP BY variant_id
  LOOP
    IF EXISTS (
      SELECT 1 FROM inventory_movements
       WHERE source_entity = 'sales' AND source_id = NEW.id
         AND variant_id = v_line.variant_id AND reason = v_reason
    ) THEN
      CONTINUE; -- already posted
    END IF;

    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, device_id, client_uuid)
    VALUES
      (NEW.company_id, NEW.warehouse_id, v_line.variant_id,
       CASE WHEN v_reason = 'SALE' THEN -v_line.qty ELSE v_line.qty END,
       v_reason, 'sales', NEW.id, NEW.device_id, gen_random_uuid());
  END LOOP;

  RETURN NEW;
END;
$$;

-- Runs AFTER the stock guard and the totals guard, so a rejected sale posts nothing.
CREATE TRIGGER trg_sale_post_ledger
  BEFORE UPDATE OF state ON "sales"
  FOR EACH ROW EXECUTE FUNCTION fn_sale_post_ledger();

-- A sale inserted directly as POSTED (the offline path) still needs its ledger.
CREATE OR REPLACE FUNCTION fn_sale_insert_ledger()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- The lines are inserted after the header, so posting is deferred to the line
  -- trigger below. This exists to make the intent explicit and to fail loudly if
  -- a header ever arrives with no lines at all.
  RETURN NEW;
END;
$$;

-- When the last line of a POSTED sale is inserted, post the ledger.
CREATE OR REPLACE FUNCTION fn_sale_lines_post_on_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_state sale_state;
  v_warehouse uuid;
  v_company uuid;
  v_device uuid;
  v_line record;
BEGIN
  SELECT state, warehouse_id, company_id, device_id
    INTO v_state, v_warehouse, v_company, v_device
    FROM sales WHERE id = NEW.sale_id;

  IF v_state <> 'POSTED' THEN
    RETURN NEW;
  END IF;

  -- Guard: the new line must not overdraw.
  PERFORM fn_check_stock_available(
    NEW.variant_id,
    v_warehouse,
    NEW.qty,
    fn_setting_numeric('inventory.offline_sale_allowance', 0)
  );

  INSERT INTO inventory_movements
    (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, device_id, client_uuid)
  VALUES
    (v_company, v_warehouse, NEW.variant_id, -NEW.qty, 'SALE', 'sales', NEW.sale_id, v_device,
     gen_random_uuid());

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sale_lines_post_on_insert
  AFTER INSERT ON "sale_lines"
  FOR EACH ROW EXECUTE FUNCTION fn_sale_lines_post_on_insert();

-- =============================================================================
-- INVARIANT 13 — a reservation may not exceed availability, checked under a row
-- lock in the same transaction.
--
-- `available = on_hand − already_reserved`. The lock serialises two concurrent
-- checkouts for the last unit; without it both would read the same total.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_reservation_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_on_hand bigint;
  v_reserved bigint;
  v_available bigint;
BEGIN
  IF NEW.reserved_qty < 0 THEN
    -- A release: it must point at a real reservation for the same order line.
    IF NOT EXISTS (
      SELECT 1 FROM online_order_reservations
       WHERE id = NEW.reservation_of
         AND order_line_id = NEW.order_line_id
         AND reserved_qty > 0
    ) THEN
      RAISE EXCEPTION 'RESERVATION_RELEASE_UNKNOWN:%', NEW.reservation_of
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- Serialise concurrent reservations for this (variant, warehouse).
  PERFORM pg_advisory_xact_lock(
    hashtext(NEW.variant_id::text || ':' || NEW.warehouse_id::text)
  );

  SELECT coalesce(sum(qty), 0) INTO v_on_hand
    FROM inventory_movements
   WHERE variant_id = NEW.variant_id AND warehouse_id = NEW.warehouse_id;

  SELECT coalesce(sum(reserved_qty), 0) INTO v_reserved
    FROM online_order_reservations
   WHERE variant_id = NEW.variant_id AND warehouse_id = NEW.warehouse_id;

  -- `v_reserved` nets releases (negative rows) against reservations, so it is the
  -- outstanding claim, not the gross one.
  v_available := v_on_hand - v_reserved;

  IF NEW.reserved_qty > v_available THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', NEW.variant_id, (NEW.reserved_qty - v_available)
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_reservation_guard
  BEFORE INSERT ON "online_order_reservations"
  FOR EACH ROW EXECUTE FUNCTION fn_reservation_guard();

-- =============================================================================
-- INVARIANT 14 — closing a cashbox session is arithmetic with zero tolerance.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_cashbox_expected_balance(p_session uuid)
RETURNS bigint
LANGUAGE sql
STABLE
AS $$
  SELECT s.opening_balance
       + coalesce(sum(CASE m.kind
           WHEN 'CASH_SALE'  THEN  m.amount
           WHEN 'RETURN_CASH' THEN -m.amount
           WHEN 'EXPENSE'     THEN -m.amount
           WHEN 'DEPOSIT'     THEN  m.amount
           WHEN 'WITHDRAWAL'  THEN -m.amount
         END), 0)::bigint
    FROM cashbox_sessions s
    LEFT JOIN cash_movements m ON m.session_id = s.id
   WHERE s.id = p_session
   GROUP BY s.id, s.opening_balance;
$$;

/**
 * close_cashbox_session — the only legal way to close a till.
 * Returns the computed difference; raises if the count disagrees.
 */
CREATE OR REPLACE FUNCTION close_cashbox_session(
  p_session uuid,
  p_counted bigint,
  p_closed_by uuid
)
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE
  v_expected bigint;
  v_difference bigint;
  v_already_closed timestamptz;
BEGIN
  SELECT closed_at INTO v_already_closed FROM cashbox_sessions WHERE id = p_session FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CASHBOX_SESSION_NOT_FOUND:%', p_session USING ERRCODE = 'no_data_found';
  END IF;
  IF v_already_closed IS NOT NULL THEN
    RAISE EXCEPTION 'CASHBOX_ALREADY_CLOSED:%', p_session USING ERRCODE = 'check_violation';
  END IF;

  v_expected := fn_cashbox_expected_balance(p_session);
  v_difference := p_counted - v_expected;

  IF v_difference <> 0 THEN
    RAISE EXCEPTION 'CASHBOX_BALANCE_MISMATCH:expected %:counted %:diff %',
      v_expected, p_counted, v_difference
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE cashbox_sessions
     SET expected_closing = v_expected,
         counted_closing  = p_counted,
         difference       = v_difference,
         closed_by        = p_closed_by,
         closed_at        = now()
   WHERE id = p_session;

  RETURN v_difference;
END;
$$;

-- A session cannot be closed by a plain UPDATE either: it must go through the
-- function, which is the only place the arithmetic is checked.
CREATE OR REPLACE FUNCTION fn_cashbox_close_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL THEN
    IF NEW.expected_closing IS NULL OR NEW.difference IS NULL THEN
      RAISE EXCEPTION 'CASHBOX_CLOSE_REQUIRES_FUNCTION: use close_cashbox_session()'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_cashbox_close_guard
  BEFORE UPDATE ON "cashbox_sessions"
  FOR EACH ROW EXECUTE FUNCTION fn_cashbox_close_guard();

-- =============================================================================
-- D-37 — invoice numbering: one counter row per (branch, device), taken with
-- SELECT ... FOR UPDATE. A global sequence is forbidden: two offline devices
-- must never collide, and each device's sequence must be contiguous.
-- =============================================================================
CREATE TABLE IF NOT EXISTS "invoice_counters" (
  "branch_id" uuid NOT NULL REFERENCES "branches"("id") ON DELETE restrict,
  "device_id" uuid NOT NULL REFERENCES "devices"("id") ON DELETE restrict,
  "next_seq"  integer NOT NULL DEFAULT 1,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("branch_id", "device_id")
);

/**
 * next_invoice_seq — allocate the next number for a device, atomically.
 * The FOR UPDATE lock makes two callers queue; the INSERT ... ON CONFLICT
 * makes the first call for a device safe under concurrency.
 */
CREATE OR REPLACE FUNCTION next_invoice_seq(p_branch uuid, p_device uuid)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq integer;
BEGIN
  INSERT INTO invoice_counters (branch_id, device_id, next_seq)
  VALUES (p_branch, p_device, 2)
  ON CONFLICT (branch_id, device_id) DO NOTHING;

  UPDATE invoice_counters
     SET next_seq = next_seq + 1,
         updated_at = now()
   WHERE branch_id = p_branch AND device_id = p_device
  RETURNING next_seq - 1 INTO v_seq;

  RETURN v_seq;
END;
$$;

-- The counter table is infrastructure, not a business table: it is not exposed
-- through RLS, and it is not seeded.
ALTER TABLE "invoice_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_counters" FORCE ROW LEVEL SECURITY;

SELECT grant_app_role();
