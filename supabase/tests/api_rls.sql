-- =====================================================================
-- api_rls.sql — RLS through the API's connection (brief §9)
-- =====================================================================
--
-- Phase 3 proved RLS with `rls.sql`, impersonating a *user*. Phase 4 adds a
-- second principal — the branch **device** — and a second connection mode — the
-- Worker, which connects as the owner and then `SET LOCAL ROLE authenticated`.
--
-- That second mode is where the Phase-3 P0 lived: an owner connection that never
-- downgrades sees everything. These assertions reproduce the Worker's exact
-- sequence and prove the downgrade is effective.
--
-- Each block: BEGIN; SET LOCAL ROLE authenticated; set_config(claims); ASSERT;
-- ROLLBACK. Nothing is committed.
--
-- Run: docker exec biggest-db psql -U postgres -d biggest -f /tmp/api_rls.sql

\set ON_ERROR_STOP on
\pset pager off
\set QUIET on

\echo 'api_rls: 14 assertions'

-- ── Fixtures ───────────────────────────────────────────────────────────────
-- Captured as the owner, before any role switch, because a downgraded session
-- cannot see them (which is the point).
SELECT c.id AS biggest_id FROM companies c WHERE c.slug = 'biggest' \gset
SELECT c.id AS acme_id FROM companies c WHERE c.slug = 'acme' \gset
SELECT b.id AS branch_a FROM branches b
  WHERE b.company_id = :'biggest_id'::uuid ORDER BY b.code LIMIT 1 \gset
SELECT d.id AS device_id, d.branch_id AS device_branch
  FROM devices d WHERE d.company_id = :'biggest_id'::uuid ORDER BY d.created_at LIMIT 1 \gset
SELECT u.id AS cashier_id FROM users u
  JOIN user_roles r ON r.user_id = u.id
  WHERE u.company_id = :'biggest_id'::uuid AND r.role_code = 'CASHIER'
  ORDER BY u.phone LIMIT 1 \gset
-- Phase 5 (block 9/10): a SECOND branch of the same company, so "in scope" and
-- "another branch of my own company" are different values in the same call.
SELECT b.id AS branch_b FROM branches b
  WHERE b.company_id = :'biggest_id'::uuid ORDER BY b.code OFFSET 1 LIMIT 1 \gset
-- A branch belonging to the OTHER company, for the tenant-crossing assertion.
SELECT b.id AS acme_branch FROM branches b
  WHERE b.company_id = :'acme_id'::uuid ORDER BY b.code LIMIT 1 \gset
SELECT w.id AS warehouse_a FROM warehouses w
  WHERE w.company_id = :'biggest_id'::uuid AND w.branch_id = :'branch_a'::uuid
  ORDER BY w.code LIMIT 1 \gset
SELECT d.id AS sale_device FROM devices d
  WHERE d.company_id = :'biggest_id'::uuid AND d.branch_id = :'branch_a'::uuid
  ORDER BY d.created_at LIMIT 1 \gset
SELECT v.id AS variant_id FROM variants v
  WHERE v.company_id = :'biggest_id'::uuid AND v.deleted_at IS NULL
  ORDER BY v.created_at LIMIT 1 \gset

\echo '--- 1. owner connection WITHOUT SET ROLE sees everything (the hazard) ---'
BEGIN;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  -- As the owner, RLS does not apply, so every company's customers are visible.
  SELECT count(*) INTO n FROM customers;
  IF n < 1 THEN RAISE EXCEPTION 'ASSERT 1 FAILED: owner should see all customers, saw %', n; END IF;
  RAISE NOTICE 'ASSERT 1 PASS: owner connection sees % customer rows', n;
END $$;
ROLLBACK;

\echo '--- 2. SET LOCAL ROLE authenticated narrows the same claims to one company ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
DO $$
DECLARE foreign_rows bigint;
BEGIN
  SELECT count(*) INTO foreign_rows FROM customers WHERE company_id <> current_company_id();
  IF foreign_rows <> 0 THEN
    RAISE EXCEPTION 'ASSERT 2 FAILED: % cross-company customers visible', foreign_rows;
  END IF;
  RAISE NOTICE 'ASSERT 2 PASS: 0 cross-company customer rows';
END $$;
ROLLBACK;

\echo '--- 3. an anon (no claims) session sees nothing ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '', true);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM customers;
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 3 FAILED: anon saw % customers', n; END IF;
  RAISE NOTICE 'ASSERT 3 PASS: anon sees 0 customers';
END $$;
ROLLBACK;

\echo '--- 4. a device cannot read users (no staff enumeration) ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'device_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'device_id',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array(:'device_branch'),
    'branch_id', :'device_branch', 'device_id', :'device_id'
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM users;
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 4 FAILED: device saw % users', n; END IF;
  RAISE NOTICE 'ASSERT 4 PASS: device sees 0 users';
END $$;
ROLLBACK;

\echo '--- 5. a device cannot read another branch''s change_log ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'device_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'device_id',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array(:'device_branch'),
    'branch_id', :'device_branch', 'device_id', :'device_id'
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n
    FROM change_log
   WHERE branch_scope IS NOT NULL
     AND NOT (branch_scope && current_branch_ids());
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 5 FAILED: % out-of-scope change_log rows', n; END IF;
  RAISE NOTICE 'ASSERT 5 PASS: 0 out-of-scope change_log rows';
END $$;
ROLLBACK;

\echo '--- 6. a device cannot read another company''s customers ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'device_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'device_id',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array(:'device_branch'),
    'branch_id', :'device_branch', 'device_id', :'device_id'
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM customers WHERE company_id = (SELECT id FROM companies WHERE slug = 'acme');
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 6 FAILED: device saw % ACME customers', n; END IF;
  RAISE NOTICE 'ASSERT 6 PASS: device sees 0 cross-company customers';
END $$;
ROLLBACK;

\echo '--- 7. a device may advance ONLY its own cursor ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'device_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'device_id',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array(:'device_branch'),
    'branch_id', :'device_branch', 'device_id', :'device_id'
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  -- Its own row is permitted...
  INSERT INTO device_cursors (device_id, company_id, last_seq, updated_at)
  VALUES (current_device_id(), current_company_id(), 1, now())
  ON CONFLICT (device_id) DO UPDATE SET last_seq = 1, updated_at = now();

  -- ...and no other device's row is even visible.
  SELECT count(*) INTO n FROM device_cursors WHERE device_id <> current_device_id();
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 7 FAILED: device sees % other cursors', n; END IF;
  RAISE NOTICE 'ASSERT 7 PASS: device writes its own cursor and sees no other';
END $$;
ROLLBACK;

\echo '--- 8. refresh_tokens are invisible to another user ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM refresh_tokens WHERE user_id <> current_user_id();
  IF n <> 0 THEN RAISE EXCEPTION 'ASSERT 8 FAILED: % foreign refresh tokens visible', n; END IF;
  RAISE NOTICE 'ASSERT 8 PASS: 0 foreign refresh tokens';
END $$;
ROLLBACK;

\echo '--- 9. fn_post_sale authorises from the JWT, not from its arguments (Phase 5) ---'
-- A CASHIER of branch A posts to branch A -> the sale exists. The SAME caller
-- posting to branch B (same company) or to another company's branch -> P0001
-- SCOPE_VIOLATION and no row. `fn_post_sale` is SECURITY DEFINER, so RLS alone
-- would not stop it: this proves the function validates scope itself.
-- Fixture ids are passed through psql variables into a temporary table: psql
-- does not interpolate `:vars` inside a dollar-quoted DO block body.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
CREATE TEMP TABLE p5_ids ON COMMIT DROP AS
  SELECT :'branch_a'::uuid AS branch_a, :'branch_b'::uuid AS branch_b,
         :'acme_branch'::uuid AS acme_branch, :'warehouse_a'::uuid AS warehouse_a,
         :'sale_device'::uuid AS sale_device, :'variant_id'::uuid AS variant_id;
DO $$
DECLARE
  f         p5_ids%ROWTYPE;
  v_ok      record;
  v_lines   jsonb;
  v_err     text;
BEGIN
  SELECT * INTO f FROM p5_ids;
  v_lines := jsonb_build_array(
               jsonb_build_object('variant_id', f.variant_id, 'qty', 1, 'unit_price', 100));

  -- (a) in scope: accepted
  SELECT * INTO v_ok FROM fn_post_sale(
    f.branch_a, f.warehouse_a, f.sale_device, NULL,
    v_lines, 0, 0, 'CASH', 100, gen_random_uuid());
  IF v_ok.status <> 'APPLIED' THEN
    RAISE EXCEPTION 'ASSERT 9 FAILED: in-scope sale returned %', v_ok.status;
  END IF;

  -- (b) another branch of the same company: refused by the function
  BEGIN
    PERFORM fn_post_sale(
      f.branch_b, f.warehouse_a, f.sale_device, NULL,
      v_lines, 0, 0, 'CASH', 100, gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 9 FAILED: cross-branch sale was accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 9 FAILED: cross-branch sale raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;

  -- (c) another company's branch: refused, not merely "not found"
  BEGIN
    PERFORM fn_post_sale(
      f.acme_branch, f.warehouse_a, f.sale_device, NULL,
      v_lines, 0, 0, 'CASH', 100, gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 9 FAILED: cross-company sale was accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 9 FAILED: cross-company sale raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;
  RAISE NOTICE 'ASSERT 9 PASS: in-scope APPLIED, cross-branch and cross-company raised SCOPE_VIOLATION';
END $$;
ROLLBACK;

\echo '--- 10. fn_cancel_sale restores exactly the sold quantity, once ---'
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
CREATE TEMP TABLE p5_ids ON COMMIT DROP AS
  SELECT :'branch_a'::uuid AS branch_a, :'warehouse_a'::uuid AS warehouse_a,
         :'sale_device'::uuid AS sale_device, :'variant_id'::uuid AS variant_id;
DO $$
DECLARE
  f          p5_ids%ROWTYPE;
  v_lines    jsonb;
  v_sale     uuid;
  v_before   int;
  v_after    int;
  v_cancel_1 text;
  v_cancel_2 text;
BEGIN
  SELECT * INTO f FROM p5_ids;
  v_lines := jsonb_build_array(
               jsonb_build_object('variant_id', f.variant_id, 'qty', 3, 'unit_price', 100));

  SELECT coalesce(sum(m.qty), 0)::int INTO v_before
    FROM inventory_movements m
   WHERE m.variant_id = f.variant_id AND m.warehouse_id = f.warehouse_a;

  SELECT s.sale_id INTO v_sale FROM fn_post_sale(
    f.branch_a, f.warehouse_a, f.sale_device, NULL,
    v_lines, 0, 0, 'CASH', 300, gen_random_uuid()) s;

  SELECT coalesce(sum(m.qty), 0)::int INTO v_after
    FROM inventory_movements m
   WHERE m.variant_id = f.variant_id AND m.warehouse_id = f.warehouse_a;
  IF v_after <> v_before - 3 THEN
    RAISE EXCEPTION 'ASSERT 10 FAILED: stock moved by % (expected -3)', v_after - v_before;
  END IF;

  SELECT c.status INTO v_cancel_1 FROM fn_cancel_sale(v_sale, 'customer changed mind') c;
  SELECT coalesce(sum(m.qty), 0)::int INTO v_after
    FROM inventory_movements m
   WHERE m.variant_id = f.variant_id AND m.warehouse_id = f.warehouse_a;
  IF v_after <> v_before THEN
    RAISE EXCEPTION 'ASSERT 10 FAILED: cancel restored to % (expected %)', v_after, v_before;
  END IF;

  -- A second cancel must not restore a second time.
  SELECT c.status INTO v_cancel_2 FROM fn_cancel_sale(v_sale, 'again') c;
  SELECT coalesce(sum(m.qty), 0)::int INTO v_after
    FROM inventory_movements m
   WHERE m.variant_id = f.variant_id AND m.warehouse_id = f.warehouse_a;
  IF v_after <> v_before THEN
    RAISE EXCEPTION 'ASSERT 10 FAILED: second cancel moved stock to % (expected %)', v_after, v_before;
  END IF;
  IF v_cancel_1 <> 'CANCELLED' OR v_cancel_2 <> 'ALREADY_CANCELLED' THEN
    RAISE EXCEPTION 'ASSERT 10 FAILED: cancel statuses % / %', v_cancel_1, v_cancel_2;
  END IF;
  RAISE NOTICE 'ASSERT 10 PASS: cancel restored exactly 3, once; second cancel is ALREADY_CANCELLED';
END $$;
ROLLBACK;

\echo '--- 11. direct INSERT into inventory_movements as authenticated is still refused ---'
-- Option C (D-56) exists precisely so this stays true. If this block ever passes,
-- the ledger is writable by the application role and the orchestrators bought
-- nothing.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier_id', 'app_metadata', json_build_object(
    'company_id', :'biggest_id', 'user_id', :'cashier_id',
    'roles', json_build_array('CASHIER'), 'branch_ids', json_build_array(:'branch_a')
  ))::text, true);
CREATE TEMP TABLE p5_ids ON COMMIT DROP AS
  SELECT :'warehouse_a'::uuid AS warehouse_a, :'variant_id'::uuid AS variant_id;
DO $$
DECLARE f p5_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM p5_ids;
  INSERT INTO inventory_movements
    (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
  VALUES (current_company_id(), f.warehouse_a, f.variant_id, 1,
          'STOCK_RECEIPT', 'probe', gen_random_uuid(), gen_random_uuid(), now());
  RAISE EXCEPTION 'ASSERT 11 FAILED: authenticated wrote a ledger row directly';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ASSERT 11 PASS: direct ledger INSERT refused with 42501 (%)', SQLERRM;
END $$;
ROLLBACK;

\echo '--- 12. every Phase-5 orchestrator is SECURITY DEFINER ---'
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(f.name, ', ') INTO missing
    FROM (VALUES ('fn_post_sale'), ('fn_cancel_sale'), ('fn_transfer_approve'),
                 ('fn_transfer_ship'), ('fn_transfer_receive'), ('fn_transfer_cancel')) AS f(name)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = f.name AND p.prosecdef);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 12 FAILED: not SECURITY DEFINER: %', missing;
  END IF;
  RAISE NOTICE 'ASSERT 12 PASS: 6/6 orchestrators have prosecdef = true';
END $$;

\echo '--- 13. EXECUTE is revoked from PUBLIC on each orchestrator ---'
-- proacl is NULL when the default (PUBLIC) grant is untouched; a non-NULL acl
-- must not contain a grantor row for PUBLIC ('' = any role).
DO $$
DECLARE leaked text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO leaked
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('fn_post_sale', 'fn_cancel_sale', 'fn_transfer_approve',
                       'fn_transfer_ship', 'fn_transfer_receive', 'fn_transfer_cancel')
     AND (p.proacl IS NULL
          OR EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=X%'));
  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 13 FAILED: PUBLIC can execute %', leaked;
  END IF;
  RAISE NOTICE 'ASSERT 13 PASS: no orchestrator grants EXECUTE to PUBLIC';
END $$;

\echo '--- 14. EXECUTE is granted to authenticated (the role the Worker sets) ---'
DO $$
DECLARE ungoverned text;
BEGIN
  SELECT string_agg(f.name, ', ') INTO ungoverned
    FROM (VALUES ('fn_post_sale'), ('fn_cancel_sale'), ('fn_transfer_approve'),
                 ('fn_transfer_ship'), ('fn_transfer_receive'), ('fn_transfer_cancel')) AS f(name)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = f.name
              AND EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE 'authenticated=X%'));
  IF ungoverned IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 14 FAILED: authenticated cannot execute %', ungoverned;
  END IF;
  RAISE NOTICE 'ASSERT 14 PASS: 6/6 orchestrators grant EXECUTE to authenticated only';
END $$;
\echo 'api_rls: 14/14 PASS'
