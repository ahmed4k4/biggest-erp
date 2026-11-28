-- =============================================================================
-- tests/transactions.sql - the Phase-3 invariants.
--
-- One named block per invariant 1-15, each with a POSITIVE and a NEGATIVE case,
-- plus the D-37 invoice-collision test. Every block runs inside a transaction
-- that is rolled back, so the database is left exactly as the seed made it.
--
-- ASCII only on purpose: this file has been through several tooling round-trips
-- and non-ASCII prose is not worth the encoding risk in a test fixture.
--
-- Run via `pnpm test:db`, which prepends supabase/tests/_assert.sql.
-- =============================================================================

\set ON_ERROR_STOP on

-- Fixtures: branch, warehouses, user, variants, three devices. Session-scoped so
-- the values survive the COMMIT below.
BEGIN;
DO $$
DECLARE
  c uuid; b uuid; b2 uuid; w_main uuid; w_branch uuid; w_branch2 uuid;
  u uuid; v uuid; v2 uuid; d uuid; i int;
BEGIN
  SELECT id INTO c FROM companies WHERE slug = 'biggest';
  SELECT id INTO b  FROM branches WHERE company_id = c ORDER BY code LIMIT 1;
  SELECT id INTO b2 FROM branches WHERE company_id = c AND id <> b ORDER BY code LIMIT 1;
  SELECT id INTO w_main    FROM warehouses WHERE company_id = c AND kind = 'MAIN' LIMIT 1;
  SELECT id INTO w_branch  FROM warehouses WHERE company_id = c AND kind = 'BRANCH' AND branch_id = b LIMIT 1;
  SELECT id INTO w_branch2 FROM warehouses WHERE company_id = c AND kind = 'BRANCH' AND branch_id = b2 LIMIT 1;
  SELECT id INTO u FROM users WHERE company_id = c ORDER BY phone LIMIT 1;
  SELECT id INTO v FROM variants WHERE company_id = c ORDER BY sku LIMIT 1;
  SELECT id INTO v2 FROM variants WHERE company_id = c ORDER BY sku OFFSET 1 LIMIT 1;

  PERFORM set_config('tx.c',  c::text,  false);
  PERFORM set_config('tx.b',  b::text,  false);
  PERFORM set_config('tx.b2', b2::text, false);
  PERFORM set_config('tx.w_main',    w_main::text,    false);
  PERFORM set_config('tx.w_branch',  w_branch::text,  false);
  PERFORM set_config('tx.w_branch2', w_branch2::text, false);
  PERFORM set_config('tx.u', u::text, false);
  PERFORM set_config('tx.v', v::text, false);
  PERFORM set_config('tx.v2', v2::text, false);

  -- The Phase-2 seed creates no devices; Phase 3 needs them. Re-runnable.
  FOR i IN 1..3 LOOP
    INSERT INTO devices (company_id, branch_id, kind, token_hash, label)
    VALUES (c, b, 'BRANCH_AGENT', 'tx-test-' || i, 'TX test device ' || i)
    ON CONFLICT (token_hash) DO UPDATE SET label = EXCLUDED.label
    RETURNING id INTO d;
    PERFORM set_config('tx.d' || i, d::text, false);
  END LOOP;
END;
$$;
COMMIT;

BEGIN;

-- =============================================================================
-- INVARIANT 1 - inventory_movements is APPEND ONLY
-- =============================================================================
DO $$
DECLARE v uuid := current_setting('tx.v')::uuid; w uuid := current_setting('tx.w_branch')::uuid;
        c uuid := current_setting('tx.c')::uuid; m uuid;
BEGIN
  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 1, 'ADJUSTMENT', 'test', gen_random_uuid()) RETURNING id INTO m;

  RAISE NOTICE '%', test.ok(true, 'I1 POSITIVE: a movement can be inserted');
  RAISE NOTICE '%', test.raises(
    format('UPDATE inventory_movements SET qty = 99 WHERE id = %L', m), '23514',
    'I1 NEGATIVE: UPDATE raises APPEND_ONLY_VIOLATION');
  RAISE NOTICE '%', test.raises(
    format('DELETE FROM inventory_movements WHERE id = %L', m), '23514',
    'I1 NEGATIVE: DELETE raises APPEND_ONLY_VIOLATION');
  RAISE NOTICE '%', test.raises('TRUNCATE inventory_movements', '23514',
    'I1 NEGATIVE: TRUNCATE is refused outside seed mode');
END;
$$;

-- =============================================================================
-- INVARIANT 2 - sales cannot be deleted; cancellation needs a full explanation
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; d uuid := current_setting('tx.d1')::uuid;
        u uuid := current_setting('tx.u')::uuid; v uuid := current_setting('tx.v')::uuid; s uuid;
BEGIN
  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 50, 'ADJUSTMENT', 'test', gen_random_uuid());

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I2-1', 9001, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;
  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  VALUES (c, s, v, 1, 10000, 0, 10000);

  RAISE NOTICE '%', test.raises(format('DELETE FROM sales WHERE id = %L', s), '23514',
    'I2 NEGATIVE: DELETE on a sale is refused');

  RAISE NOTICE '%', test.raises(
    format($q$UPDATE sales SET state='CANCELLED', cancelled_reason='no', cancelled_by=%L, cancelled_at=now() WHERE id=%L$q$, u, s),
    '23514', 'I2 NEGATIVE: a reason shorter than 5 chars is refused');

  RAISE NOTICE '%', test.raises(
    format($q$UPDATE sales SET state='CANCELLED', cancelled_reason='customer changed mind', cancelled_at=now() WHERE id=%L$q$, s),
    '23514', 'I2 NEGATIVE: cancelling without cancelled_by is refused');

  UPDATE sales SET state='CANCELLED', cancelled_reason='customer changed mind',
                   cancelled_by=u, cancelled_at=now() WHERE id=s;
  RAISE NOTICE '%', test.eq((SELECT state FROM sales WHERE id=s), 'CANCELLED'::sale_state,
    'I2 POSITIVE: a fully explained cancellation is accepted');
END;
$$;

-- =============================================================================
-- INVARIANT 3 - cancelling a sale restores stock line by line
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; d uuid := current_setting('tx.d1')::uuid;
        u uuid := current_setting('tx.u')::uuid; v uuid := current_setting('tx.v')::uuid;
        s uuid; before_qty bigint; after_qty bigint; restore_count int;
BEGIN
  -- Fixture reset: allowed only through the documented seed-mode GUC (D-41).
  PERFORM set_config('app.seed_mode', 'on', false);
  DELETE FROM inventory_movements WHERE warehouse_id=w AND variant_id=v;
  PERFORM set_config('app.seed_mode', 'off', false);

  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 20, 'ADJUSTMENT', 'test', gen_random_uuid());
  before_qty := fn_on_hand(v, w);

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I3-1', 9002, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;
  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  VALUES (c, s, v, 4, 10000, 0, 40000);

  RAISE NOTICE '%', test.eq(fn_on_hand(v, w), before_qty - 4, 'I3 POSITIVE: POST debits 4 units');

  UPDATE sales SET state='CANCELLED', cancelled_reason='wrong size returned',
                   cancelled_by=u, cancelled_at=now() WHERE id=s;

  SELECT fn_on_hand(v, w) INTO after_qty;
  SELECT count(*) INTO restore_count FROM inventory_movements WHERE source_id=s AND reason='CANCEL_SALE';

  RAISE NOTICE '%', test.eq(after_qty, before_qty, 'I3 POSITIVE: CANCEL restores stock to the pre-sale level');
  RAISE NOTICE '%', test.eq(restore_count, 1,
    'I3 POSITIVE: exactly one CANCEL_SALE movement per variant is posted');
  RAISE NOTICE '%', test.eq((SELECT total FROM sales WHERE id=s), 40000::bigint,
    'I3 POSITIVE: cancellation does not alter the money');
END;
$$;

-- =============================================================================
-- INVARIANT 4 - sale totals are arithmetic
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; d uuid := current_setting('tx.d1')::uuid;
        u uuid := current_setting('tx.u')::uuid; v uuid := current_setting('tx.v')::uuid;
        v2 uuid := current_setting('tx.v2')::uuid; s uuid; sub bigint; tot bigint;
BEGIN
  PERFORM set_config('app.seed_mode', 'on', false);
  DELETE FROM inventory_movements WHERE warehouse_id=w AND variant_id IN (v, v2);
  PERFORM set_config('app.seed_mode', 'off', false);

  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 50, 'ADJUSTMENT', 'test', gen_random_uuid()),
         (c, w, v2, 50, 'ADJUSTMENT', 'test', gen_random_uuid());

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I4-1', 9003, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;

  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  VALUES (c, s, v,  2, 10000, 0,    20000),
         (c, s, v2, 1, 30000, 5000, 25000);

  SELECT subtotal INTO sub FROM sales WHERE id=s;
  RAISE NOTICE '%', test.eq(sub, 45000::bigint, 'I4 POSITIVE: subtotal = sum of line_total (20000 + 25000)');

  UPDATE sales SET sale_discount = 5000, tax = 2000 WHERE id=s;
  SELECT total INTO tot FROM sales WHERE id=s;
  RAISE NOTICE '%', test.eq(tot, 42000::bigint, 'I4 POSITIVE: total = 45000 - 5000 + 2000');

  RAISE NOTICE '%', test.raises(
    format('UPDATE sales SET subtotal = 99999 WHERE id = %L', s), '23514',
    'I4 NEGATIVE: a subtotal that disagrees with the lines is refused');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
             VALUES (%L, %L, %L, 0, 100, 0, 0)$q$, c, s, v), '23514',
    'I4 NEGATIVE: a line with qty = 0 is refused');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
             VALUES (%L, %L, %L, 2, 10000, 0, 999)$q$, c, s, v), '23514',
    'I4 NEGATIVE: a line_total that is not qty*price - discount is refused');
END;
$$;

-- =============================================================================
-- INVARIANT 5 - offline oversell honouring inventory.offline_sale_allowance
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; d uuid := current_setting('tx.d1')::uuid;
        u uuid := current_setting('tx.u')::uuid; v uuid := current_setting('tx.v')::uuid; s uuid;
BEGIN
  PERFORM set_config('app.seed_mode', 'on', false);
  DELETE FROM inventory_movements WHERE warehouse_id=w AND variant_id=v;
  PERFORM set_config('app.seed_mode', 'off', false);
  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 5, 'ADJUSTMENT', 'test', gen_random_uuid());

  RAISE NOTICE '%', test.eq(fn_setting_numeric('inventory.offline_sale_allowance', 0), 0::numeric,
    'I5 POSITIVE: allowance defaults to 0');

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I5-0', 9004, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
             VALUES (%L, %L, %L, 6, 1000, 0, 6000)$q$, c, s, v), '23514',
    'I5 NEGATIVE: allowance=0 rejects an oversell of 1');

  RAISE NOTICE '%', test.ok(EXISTS (SELECT 1 FROM sales WHERE id = s AND state = 'POSTED'),
    'I5 POSITIVE: the rejected line leaves the sale intact');

  -- allowance = 3
  INSERT INTO settings_versions (company_id, registry_key, version, payload)
  VALUES (c, 'inventory.offline_sale_allowance', 99, '3'::jsonb);

  RAISE NOTICE '%', test.eq(fn_setting_numeric('inventory.offline_sale_allowance', 0), 3::numeric,
    'I5 POSITIVE: allowance=3 is read from settings');

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I5-1', 9005, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;
  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  VALUES (c, s, v, 8, 1000, 0, 8000);
  RAISE NOTICE '%', test.eq(fn_on_hand(v, w), -3::bigint,
    'I5 POSITIVE: allowance=3 accepts an excess of exactly 3 (on-hand -3)');

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I5-2', 9006, 'POSTED', 'CASH', gen_random_uuid(), now())
  RETURNING id INTO s;
  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
             VALUES (%L, %L, %L, 4, 1000, 0, 4000)$q$, c, s, v), '23514',
    'I5 NEGATIVE: allowance=3 rejects a further excess of 4');
END;
$$;

-- =============================================================================
-- INVARIANT 6 - sales.client_uuid is unique; a duplicate is an idempotent SKIP
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; d uuid := current_setting('tx.d1')::uuid;
        u uuid := current_setting('tx.u')::uuid; cu uuid := gen_random_uuid(); n int;
BEGIN
  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I6-1', 9007, 'POSTED', 'CASH', cu, now());

  INSERT INTO sales (company_id, branch_id, warehouse_id, device_id, cashier_id, invoice_number,
                     invoice_seq, state, payment_method, client_uuid, happened_at_device)
  VALUES (c, b, w, d, u, 'I6-2', 9008, 'POSTED', 'CASH', cu, now());

  SELECT count(*) INTO n FROM sales WHERE client_uuid = cu;
  RAISE NOTICE '%', test.eq(n, 1, 'I6 POSITIVE: a duplicate client_uuid creates no second row');
  RAISE NOTICE '%', test.ok(NOT EXISTS (SELECT 1 FROM sales WHERE invoice_number = 'I6-2'),
    'I6 POSITIVE: the retry did not consume an invoice number');
END;
$$;

-- =============================================================================
-- INVARIANT 7 - transfer state machine
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; w1 uuid := current_setting('tx.w_main')::uuid;
        w2 uuid := current_setting('tx.w_branch')::uuid; t uuid;
BEGIN
  INSERT INTO transfers (company_id, reference, source_warehouse_id, destination_warehouse_id,
                         state, client_uuid, happened_at_device)
  VALUES (c, 'I7-1', w1, w2, 'DRAFT', gen_random_uuid(), now()) RETURNING id INTO t;

  RAISE NOTICE '%', test.raises(
    format('UPDATE transfers SET state = %L WHERE id = %L', 'RECEIVED', t), '23514',
    'I7 NEGATIVE: DRAFT -> RECEIVED is an INVALID_STATE_TRANSITION');
  RAISE NOTICE '%', test.raises(
    format('UPDATE transfers SET state = %L WHERE id = %L', 'IN_TRANSIT', t), '23514',
    'I7 NEGATIVE: DRAFT -> IN_TRANSIT is refused');

  UPDATE transfers SET state='APPROVED' WHERE id=t;
  RAISE NOTICE '%', test.ok((SELECT approved_at IS NOT NULL FROM transfers WHERE id=t),
    'I7 POSITIVE: DRAFT -> APPROVED sets approved_at');

  RAISE NOTICE '%', test.raises(
    format('UPDATE transfers SET state = %L WHERE id = %L', 'IN_TRANSIT', t), '23514',
    'I7 NEGATIVE: APPROVED -> IN_TRANSIT skips PREPARING and is refused');
END;
$$;

-- =============================================================================
-- INVARIANT 8 - qty_received <= qty_sent
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; w1 uuid := current_setting('tx.w_main')::uuid;
        w2 uuid := current_setting('tx.w_branch')::uuid; v uuid := current_setting('tx.v')::uuid;
        t uuid; l uuid;
BEGIN
  INSERT INTO transfers (company_id, reference, source_warehouse_id, destination_warehouse_id,
                         state, client_uuid, happened_at_device)
  VALUES (c, 'I8-1', w1, w2, 'DRAFT', gen_random_uuid(), now()) RETURNING id INTO t;
  INSERT INTO transfer_lines (company_id, transfer_id, variant_id, qty_sent)
  VALUES (c, t, v, 5) RETURNING id INTO l;

  RAISE NOTICE '%', test.raises(
    format('UPDATE transfer_lines SET qty_received = 6 WHERE id = %L', l), '23514',
    'I8 NEGATIVE: qty_received > qty_sent is refused');
  RAISE NOTICE '%', test.raises(
    format('UPDATE transfer_lines SET qty_received = -1 WHERE id = %L', l), '23514',
    'I8 NEGATIVE: a negative qty_received is refused');

  UPDATE transfer_lines SET qty_received = 5 WHERE id=l;
  RAISE NOTICE '%', test.eq((SELECT qty_received FROM transfer_lines WHERE id=l), 5,
    'I8 POSITIVE: qty_received = qty_sent is allowed');
END;
$$;

-- =============================================================================
-- INVARIANT 9 - cannot leave IN_TRANSIT with nothing received
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; w1 uuid := current_setting('tx.w_main')::uuid;
        w2 uuid := current_setting('tx.w_branch')::uuid; v uuid := current_setting('tx.v')::uuid; t uuid;
BEGIN
  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w1, v, 100, 'ADJUSTMENT', 'test', gen_random_uuid());

  INSERT INTO transfers (company_id, reference, source_warehouse_id, destination_warehouse_id,
                         state, client_uuid, happened_at_device)
  VALUES (c, 'I9-1', w1, w2, 'DRAFT', gen_random_uuid(), now()) RETURNING id INTO t;
  INSERT INTO transfer_lines (company_id, transfer_id, variant_id, qty_sent) VALUES (c, t, v, 5);

  UPDATE transfers SET state='APPROVED'   WHERE id=t;
  UPDATE transfers SET state='PREPARING'  WHERE id=t;
  UPDATE transfers SET state='IN_TRANSIT' WHERE id=t;
  RAISE NOTICE '%', test.eq((SELECT state FROM transfers WHERE id=t), 'IN_TRANSIT'::transfer_state,
    'I9 POSITIVE: PREPARING -> IN_TRANSIT is allowed');

  RAISE NOTICE '%', test.raises(
    format('UPDATE transfers SET state = %L WHERE id = %L', 'RECEIVED', t), '23514',
    'I9 NEGATIVE: IN_TRANSIT -> RECEIVED with nothing received is refused');
END;
$$;

-- =============================================================================
-- INVARIANT 10 - attendance_events is APPEND ONLY with both clocks
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        u uuid := current_setting('tx.u')::uuid; d uuid := current_setting('tx.d1')::uuid; e uuid;
BEGIN
  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid)
  VALUES (c, b, u, d, 'IN', 'ON_TIME', 1, now(), '2026-11-01', gen_random_uuid())
  RETURNING id INTO e;

  RAISE NOTICE '%', test.ok(true, 'I10 POSITIVE: an attendance event with both clocks is accepted');
  RAISE NOTICE '%', test.raises(format('UPDATE attendance_events SET points = 5 WHERE id = %L', e),
    '23514', 'I10 NEGATIVE: UPDATE raises APPEND_ONLY_VIOLATION');
  RAISE NOTICE '%', test.raises(format('DELETE FROM attendance_events WHERE id = %L', e),
    '23514', 'I10 NEGATIVE: DELETE raises APPEND_ONLY_VIOLATION');
  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO attendance_events (company_id, branch_id, user_id, kind, status, work_date, client_uuid)
             VALUES (%L, %L, %L, 'IN', 'ON_TIME', '2026-11-02', gen_random_uuid())$q$, c, b, u),
    '23502', 'I10 NEGATIVE: an event without device_id / clocks violates NOT NULL');
END;
$$;

-- =============================================================================
-- INVARIANT 11 - corrections reference a real event and name an approver
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        u uuid := current_setting('tx.u')::uuid; d uuid := current_setting('tx.d1')::uuid; e uuid;
BEGIN
  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid)
  VALUES (c, b, u, d, 'IN', 'LATE', -2, now(), '2026-10-08', gen_random_uuid())
  RETURNING id INTO e;

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
              happened_at_device, work_date, client_uuid, correction_of_id, correction_reason)
              VALUES (%L, %L, %L, %L, 'IN', 'ON_TIME', 1, now(), '2026-10-08', gen_random_uuid(), %L, 'forgot badge')$q$,
           c, b, u, d, e),
    '23514', 'I11 NEGATIVE: a correction without approved_by is refused');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
              happened_at_device, work_date, client_uuid, correction_of_id, correction_reason)
              VALUES (%L, %L, %L, %L, 'IN', 'ON_TIME', 1, now(), '2026-10-08', gen_random_uuid(), %L, 'no')$q$,
           c, b, u, d, e),
    '23514', 'I11 NEGATIVE: a correction reason shorter than 5 chars is refused');

  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid,
                                 correction_of_id, correction_reason, approved_by)
  VALUES (c, b, u, d, 'IN', 'ON_TIME', 1, now(), '2026-10-08', gen_random_uuid(),
          e, 'badge forgotten, verified by manager', u);
  RAISE NOTICE '%', test.ok(true, 'I11 POSITIVE: a complete correction is accepted');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
              happened_at_device, work_date, client_uuid, correction_of_id, correction_reason, approved_by)
              VALUES (%L, %L, %L, %L, 'IN', 'ON_TIME', 1, now(), '2026-10-05', gen_random_uuid(), gen_random_uuid(), 'phantom event', %L)$q$,
           c, b, u, d, u),
    '23514', 'I11 NEGATIVE: a correction pointing at an unknown event is refused');
END;
$$;

-- =============================================================================
-- INVARIANT 12 - no two IN events without an OUT between them
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        u uuid := current_setting('tx.u')::uuid; d uuid := current_setting('tx.d1')::uuid;
BEGIN
  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid)
  VALUES (c, b, u, d, 'IN', 'ON_TIME', 1, now(), '2026-09-01', gen_random_uuid());

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
              happened_at_device, work_date, client_uuid)
              VALUES (%L, %L, %L, %L, 'IN', 'ON_TIME', 1, now() + interval '1 hour', '2026-09-01', gen_random_uuid())$q$,
           c, b, u, d),
    '23514', 'I12 NEGATIVE: a second IN with no OUT between them is refused');

  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid)
  VALUES (c, b, u, d, 'OUT', 'ON_TIME', 1, now() + interval '8 hours', '2026-09-01', gen_random_uuid());
  INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                                 happened_at_device, work_date, client_uuid)
  VALUES (c, b, u, d, 'IN', 'ON_TIME', 1, now() + interval '9 hours', '2026-09-01', gen_random_uuid());
  RAISE NOTICE '%', test.ok(true, 'I12 POSITIVE: IN -> OUT -> IN on the same day is allowed');
END;
$$;

-- =============================================================================
-- INVARIANT 13 - a reservation cannot exceed availability
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        w uuid := current_setting('tx.w_branch')::uuid; v uuid := current_setting('tx.v')::uuid;
        o uuid; ol uuid; r uuid;
BEGIN
  PERFORM set_config('app.seed_mode', 'on', false);
  DELETE FROM inventory_movements WHERE warehouse_id=w AND variant_id=v;
  PERFORM set_config('app.seed_mode', 'off', false);
  INSERT INTO inventory_movements (company_id, warehouse_id, variant_id, qty, reason, source_entity, client_uuid)
  VALUES (c, w, v, 10, 'ADJUSTMENT', 'test', gen_random_uuid());

  INSERT INTO online_orders (company_id, branch_id, order_number, state, client_uuid, happened_at_device)
  VALUES (c, b, 'I13-1', 'PENDING', gen_random_uuid(), now()) RETURNING id INTO o;
  INSERT INTO online_order_lines (company_id, order_id, variant_id, qty, unit_price, line_total)
  VALUES (c, o, v, 10, 10000, 100000) RETURNING id INTO ol;

  INSERT INTO online_order_reservations (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty)
  VALUES (c, o, ol, w, v, 6) RETURNING id INTO r;
  RAISE NOTICE '%', test.ok(true, 'I13 POSITIVE: a reservation inside availability is accepted');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO online_order_reservations (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty)
             VALUES (%L, %L, %L, %L, %L, 5)$q$, c, o, ol, w, v),
    '23514', 'I13 NEGATIVE: reserving beyond the remaining 4 is refused');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO online_order_reservations (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty, reservation_of)
             VALUES (%L, %L, %L, %L, %L, -1, gen_random_uuid())$q$, c, o, ol, w, v),
    '23514', 'I13 NEGATIVE: a release pointing at an unknown reservation is refused');

  INSERT INTO online_order_reservations (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty, reservation_of)
  VALUES (c, o, ol, w, v, -6, r);
  INSERT INTO online_order_reservations (company_id, order_id, order_line_id, warehouse_id, variant_id, reserved_qty)
  VALUES (c, o, ol, w, v, 9);
  RAISE NOTICE '%', test.ok(true,
    'I13 POSITIVE: after a release of 6 the full 9 remaining units can be reserved');
END;
$$;

-- =============================================================================
-- INVARIANT 14 - cashbox close is exact
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        u uuid := current_setting('tx.u')::uuid; box uuid; s uuid; d bigint;
BEGIN
  INSERT INTO cashboxes (company_id, branch_id, name) VALUES (c, b, 'I14 box') RETURNING id INTO box;
  INSERT INTO cashbox_sessions (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
  VALUES (c, box, b, u, 100000, gen_random_uuid()) RETURNING id INTO s;

  INSERT INTO cash_movements (company_id, session_id, kind, amount, client_uuid, happened_at_device)
  VALUES (c, s, 'DEPOSIT',   50000, gen_random_uuid(), now()),
         (c, s, 'EXPENSE',   10000, gen_random_uuid(), now()),
         (c, s, 'DEPOSIT',   20000, gen_random_uuid(), now()),
         (c, s, 'WITHDRAWAL',  5000, gen_random_uuid(), now());

  RAISE NOTICE '%', test.eq(fn_cashbox_expected_balance(s), 155000::bigint,
    'I14 POSITIVE: expected = 100000 + 50000(deposit) - 10000(expense) + 20000 - 5000');

  RAISE NOTICE '%', test.raises(
    format('SELECT close_cashbox_session(%L, %s, %L)', s, 155001, u), '23514',
    'I14 NEGATIVE: an off-by-one close is refused');

  d := close_cashbox_session(s, 155000, u);
  RAISE NOTICE '%', test.eq(d, 0::bigint, 'I14 POSITIVE: an exact close is accepted with difference 0');
  RAISE NOTICE '%', test.ok((SELECT closed_at IS NOT NULL FROM cashbox_sessions WHERE id=s),
    'I14 POSITIVE: the session is marked closed');

  RAISE NOTICE '%', test.raises(
    format('SELECT close_cashbox_session(%L, %s, %L)', s, 155000, u), '23514',
    'I14 NEGATIVE: closing an already-closed session is refused');
END;
$$;

-- =============================================================================
-- INVARIANT 15 - expenses are positive, explained and categorised
-- =============================================================================
DO $$
DECLARE c uuid := current_setting('tx.c')::uuid; b uuid := current_setting('tx.b')::uuid;
        box uuid; s uuid;
BEGIN
  INSERT INTO cashboxes (company_id, branch_id, name) VALUES (c, b, 'I15 box') RETURNING id INTO box;
  INSERT INTO cashbox_sessions (company_id, cashbox_id, branch_id, opening_balance, client_uuid)
  VALUES (c, box, b, 0, gen_random_uuid()) RETURNING id INTO s;

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO expenses (company_id, session_id, category, amount, note, client_uuid, happened_at_device)
             VALUES (%L, %L, 'RENT', 0, 'monthly rent', gen_random_uuid(), now())$q$, c, s),
    '23514', 'I15 NEGATIVE: a zero amount is refused');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO expenses (company_id, session_id, category, amount, note, client_uuid, happened_at_device)
             VALUES (%L, %L, 'RENT', 1000, 'ab', gen_random_uuid(), now())$q$, c, s),
    '23514', 'I15 NEGATIVE: a note shorter than 3 chars is refused');

  INSERT INTO expenses (company_id, session_id, category, amount, note, client_uuid, happened_at_device)
  VALUES (c, s, 'RENT', 1000, 'monthly rent', gen_random_uuid(), now());
  RAISE NOTICE '%', test.ok(true, 'I15 POSITIVE: a categorised expense is accepted');

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO expenses (company_id, session_id, category, amount, note, client_uuid, happened_at_device)
             VALUES (%L, %L, 'PIZZA', 1000, 'lunch', gen_random_uuid(), now())$q$, c, s),
    '22P02', 'I15 NEGATIVE: an unknown category is rejected by the enum');
END;
$$;

-- =============================================================================
-- D-37 - invoice numbering: 10,000 allocations across 3 devices, zero collisions
-- =============================================================================
DO $$
DECLARE b uuid := current_setting('tx.b')::uuid;
        d uuid[]; i int; seqs int[] := '{}'; devs uuid[] := '{}'; dup int;
BEGIN
  d := ARRAY[current_setting('tx.d1')::uuid, current_setting('tx.d2')::uuid, current_setting('tx.d3')::uuid];

  FOR i IN 1..10000 LOOP
    devs := devs || d[(i % 3) + 1];
    seqs := seqs || next_invoice_seq(b, d[(i % 3) + 1]);
  END LOOP;

  SELECT count(*) INTO dup FROM (
    SELECT u.dev, u.seq
      FROM unnest(devs, seqs) AS u(dev, seq)
     GROUP BY u.dev, u.seq
    HAVING count(*) > 1
  ) x;

  RAISE NOTICE '%', test.eq(array_length(seqs, 1), 10000, 'D37 POSITIVE: 10,000 allocations returned 10,000 numbers');
  RAISE NOTICE '%', test.eq(dup, 0, 'D37 POSITIVE: zero (device, seq) collisions across 3 devices');
END;
$$;

ROLLBACK;
