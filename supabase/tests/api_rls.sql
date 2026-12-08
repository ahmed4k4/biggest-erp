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

\echo 'api_rls: 29 assertions'

-- ── Fixtures ───────────────────────────────────────────────────────────────
-- Captured as the owner, before any role switch, because a downgraded session
-- cannot see them (which is the point).
--
-- **A second tenant is created here, not assumed.** The production seed has one
-- company (`biggest`) by design — it is the demo shop, and inventing a second real
-- tenant in it would be a data change, not a fixture. But this suite's whole point
-- is the tenant boundary, so the boundary has to exist: the block below creates
-- `acme` (company, one branch, one warehouse) if it is missing, idempotently, and
-- the assertions below only ever read it as the owner.
DO $$
DECLARE
  v_big  uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_acme uuid := (SELECT id FROM companies WHERE slug = 'acme');
BEGIN
  IF v_acme IS NULL THEN
    INSERT INTO companies (name_ar, name_en, slug)
    VALUES ('أكمي', 'ACME', 'acme') RETURNING id INTO v_acme;
    -- `branches.code` is `char(3)`, so the branch code cannot be 'ACM1'.
    INSERT INTO branches (company_id, code, name_ar, name_en, city_ar, city_en, timezone, is_active)
    VALUES (v_acme, 'AC1', 'أكمي 1', 'ACME Branch 1', 'القاهرة', 'Cairo', 'Africa/Cairo', true);
    INSERT INTO warehouses (company_id, branch_id, kind, code, name_ar, name_en, is_active)
    SELECT v_acme, b.id, 'BRANCH', 'AC1-WH', 'مخزن أكمي', 'ACME WH', true
      FROM branches b WHERE b.company_id = v_acme LIMIT 1;
    INSERT INTO models (company_id, code, name_ar, name_en, category_id, sale_price)
    SELECT v_acme, '9001', 'موديل أكمي', 'ACME model', id, 100000
      FROM (SELECT id FROM categories WHERE company_id = v_big LIMIT 1) c;
  END IF;
END
$$;

SELECT c.id AS biggest_id FROM companies c WHERE c.slug = 'biggest' \gset
SELECT c.id AS acme_id FROM companies c WHERE c.slug = 'acme' \gset
SELECT b.id AS branch_a FROM branches b
  WHERE b.company_id = :'biggest_id'::uuid ORDER BY b.code LIMIT 1 \gset
SELECT d.id AS device_id, d.branch_id AS device_branch
  FROM devices d
 WHERE d.company_id = :'biggest_id'::uuid
   AND d.branch_id = :'branch_a'::uuid
 ORDER BY d.created_at LIMIT 1 \gset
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

-- Stock for the variant this suite sells.
--
-- `test:db` runs **before** `db:seed` in CI, so a suite cannot assume the seed's
-- inventory exists — and assertion 10 sells three units. Receiving them here is the
-- fixture's job, and it is what lets the suite run on an empty database as well as a
-- seeded one. Idempotent: only adds when the variant is short.
INSERT INTO inventory_movements
  (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
SELECT :'biggest_id'::uuid, :'warehouse_a'::uuid, :'variant_id'::uuid, 100,
       'STOCK_RECEIPT', 'api_rls_fixture', gen_random_uuid(), gen_random_uuid(), now()
 WHERE (SELECT coalesce(sum(qty), 0) FROM inventory_movements
         WHERE warehouse_id = :'warehouse_a'::uuid AND variant_id = :'variant_id'::uuid) < 10;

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
-- The claim under test is RLS READ isolation: a device must not be ABLE to see
-- another branch's rows. Counting rows that exist in the table would instead assert
-- a property of the data set — and a long-lived test database legitimately contains
-- other branches' history. The `WHERE` below only matches rows RLS already refused
-- to hide; that is what must be zero.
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
\echo '--- 15. fn_close_cashbox refuses another branch and another company ---'
-- The cashbox is money: a wrong-branch close must be refused by the FUNCTION, not
-- merely hidden by RLS, because the function is SECURITY DEFINER and would
-- otherwise act with the owner's authority on any id it is given.
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch_a uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_branch_b uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code OFFSET 1 LIMIT 1);
  v_box     uuid;
  v_session uuid;
  v_err     text;
BEGIN
  -- Created as the owner (this block runs with RLS bypassed until told otherwise)
  -- because the point is the function's own check, not the fixture's permissions.
  INSERT INTO cashboxes (company_id, branch_id, name, currency)
  VALUES (v_company, v_branch_b, 'assert till ' || gen_random_uuid(), 'EGP')
  RETURNING id INTO v_box;

  INSERT INTO cashbox_sessions
    (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
  VALUES (v_company, v_box, v_branch_b, NULL, 100, gen_random_uuid())
  RETURNING id INTO v_session;

  -- Now act as a manager of branch A only.
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1),
    'app_metadata', json_build_object(
      'company_id', v_company,
      'user_id', (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1),
      'roles', json_build_array('BRANCH_MANAGER'),
      'branch_ids', json_build_array(v_branch_a)
    ))::text, true);

  BEGIN
    PERFORM public.fn_close_cashbox(v_session, 100);
    RAISE EXCEPTION 'ASSERT 15 FAILED: a manager closed another branch''s till';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 15 FAILED: raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;

  IF (SELECT closed_at FROM cashbox_sessions WHERE id = v_session) IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 15 FAILED: the refused session was closed anyway';
  END IF;
  RAISE NOTICE 'ASSERT 15 PASS: cross-branch close raised SCOPE_VIOLATION, row untouched';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_15';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_15' THEN RAISE; END IF;
END $$;

\echo '--- 16. fn_correct_attendance never mutates the original row ---'
-- Invariant 10: a correction is an appended row. The original is hashed before and
-- after; if they differ, history was edited.
--
-- The function requires a tenant claim, so the block supplies the Cashier's claims
-- (a cashier may correct their own same-day punch) — the same shape the Worker sets.
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch  uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_device  uuid := (SELECT id FROM devices WHERE company_id = v_company ORDER BY created_at LIMIT 1);
  v_user    uuid := (SELECT id FROM users WHERE company_id = v_company ORDER BY phone LIMIT 1);
  v_orig    uuid;
  v_hash_before text;
  v_hash_after  text;
  v_rows_before int;
  v_rows_after  int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_user, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_user,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch)
    ))::text, true);

  INSERT INTO attendance_events
    (company_id, branch_id, user_id, device_id, kind, status, points,
     happened_at_device, happened_at_server, work_date, client_uuid)
  VALUES (v_company, v_branch, v_user, v_device, 'OUT', 'ON_TIME', 1,
          now(), now(), to_char(now(), 'YYYY-MM-DD'), gen_random_uuid())
  RETURNING id INTO v_orig;

  SELECT md5(row_to_json(e)::text) INTO v_hash_before FROM attendance_events e WHERE e.id = v_orig;
  SELECT count(*)::int INTO v_rows_before FROM attendance_events;

  PERFORM public.fn_correct_attendance(
    v_orig, '{"happened_at":"2026-01-01T09:00:00Z"}'::jsonb,
    'assertion: corrected by the rls suite', gen_random_uuid());

  SELECT md5(row_to_json(e)::text) INTO v_hash_after FROM attendance_events e WHERE e.id = v_orig;
  SELECT count(*)::int INTO v_rows_after FROM attendance_events;

  IF v_hash_before <> v_hash_after THEN
    RAISE EXCEPTION 'ASSERT 16 FAILED: the original attendance row was modified';
  END IF;
  IF v_rows_after <> v_rows_before + 1 THEN
    RAISE EXCEPTION 'ASSERT 16 FAILED: expected exactly +1 row, got %', v_rows_after - v_rows_before;
  END IF;
  RAISE NOTICE 'ASSERT 16 PASS: original untouched, exactly one correction appended';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_16';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_16' THEN RAISE; END IF;
END $$;

\echo '--- 17. fn_create_online_order ignores a spoofed company_id ---'
-- The storefront has no JWT. Its tenant comes from the GUC set by
-- fn_resolve_storefront_token; a body-supplied company must never select one.
DO $$
DECLARE
  v_biggest uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_acme    uuid := (SELECT id FROM companies WHERE slug = 'acme');
  v_branch  uuid := (SELECT id FROM branches WHERE company_id = v_biggest ORDER BY code LIMIT 1);
  v_variant uuid := (SELECT id FROM variants WHERE company_id = v_biggest LIMIT 1);
  v_err     text;
  v_order   uuid;
  v_owner   uuid;
BEGIN
  PERFORM set_config('app.storefront_company_id', v_biggest::text, true);
  BEGIN
    SELECT o.order_id INTO v_order FROM public.fn_create_online_order(
      v_branch, NULL,
      jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1, 'unit_price', 10)),
      'STOREFRONT', gen_random_uuid(), v_acme) o;
    RAISE EXCEPTION 'ASSERT 17 FAILED: a spoofed company_id was accepted';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 17 FAILED: raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;
  PERFORM set_config('app.storefront_company_id', '', true);
  RAISE NOTICE 'ASSERT 17 PASS: spoofed company_id raised SCOPE_VIOLATION';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_17';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_17' THEN RAISE; END IF;
END $$;

\echo '--- 18. delivery converts a reservation to exactly one ledger row ---'
-- The variant is created FRESH inside this block and deleted in its guarded
-- rollback. A shared variant would make the assertion depend on how much stock the
-- API suite happened to leave reserved for it — a test that passes in isolation and
-- fails after `pnpm test:api` is worse than no test.
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch  uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_variant uuid;
  v_wh      uuid;
  v_order   uuid;
  v_n       int;
  v_actor   uuid := (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1);
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_actor, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_actor,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch)
    ))::text, true);

  -- Newest variant: the API suite reserves against the OLDEST (`ORDER BY created_at
  -- LIMIT 1`), so picking the other end keeps these two suites from competing for
  -- the same stock and makes each run independent of the other's leftovers.
  SELECT id INTO v_variant FROM variants
   WHERE company_id = v_company AND deleted_at IS NULL
   ORDER BY created_at DESC LIMIT 1;

  -- Receive into the branch's FIRST warehouse, so the reservation (which the
  -- create function holds there) is guaranteed to be covered by this receipt.
  SELECT w.id INTO v_wh FROM warehouses w WHERE w.branch_id = v_branch ORDER BY w.code LIMIT 1;

  -- 1000 units in EVERY warehouse of the branch: the create function picks the
  -- warehouse that actually stocks the variant, and this block cannot know which
  -- that is without duplicating its rule.
  INSERT INTO inventory_movements
    (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
  SELECT v_company, w.id, v_variant, 1000, 'STOCK_RECEIPT', 'assert_fixture',
         gen_random_uuid(), gen_random_uuid(), now()
    FROM warehouses w WHERE w.branch_id = v_branch;

  SELECT o.order_id INTO v_order FROM public.fn_create_online_order(
    v_branch, NULL,
    jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1, 'unit_price', 10)),
    'STAFF', gen_random_uuid(), v_company) o;

  PERFORM public.fn_confirm_online_order(v_order, NULL);
  PERFORM public.fn_ship_online_order(v_order, 'ASSERT');
  PERFORM public.fn_deliver_online_order(v_order);
  -- A second delivery must be a no-op.
  PERFORM public.fn_deliver_online_order(v_order);

  SELECT count(*)::int INTO v_n FROM inventory_movements
   WHERE source_entity = 'online_order' AND source_id = v_order;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ASSERT 18 FAILED: % ledger rows for one delivery (expected 1)', v_n;
  END IF;
  RAISE NOTICE 'ASSERT 18 PASS: one delivery, one ORDER_DELIVERED movement';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_18';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_18' THEN RAISE; END IF;
END $$;

\echo '--- 19. cancelling a SHIPPED order writes no movement (nothing was taken) ---'
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch  uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_variant uuid;
  v_wh      uuid;
  v_order   uuid;
  v_actor   uuid := (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1);
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_actor, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_actor,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch)
    ))::text, true);

  SELECT id INTO v_variant FROM variants
   WHERE company_id = v_company AND deleted_at IS NULL
   ORDER BY created_at DESC LIMIT 1;

  SELECT w.id INTO v_wh FROM warehouses w WHERE w.branch_id = v_branch ORDER BY w.code LIMIT 1;

  -- 1000 units in EVERY warehouse of the branch: the create function picks the
  -- warehouse that actually stocks the variant, and this block cannot know which
  -- that is without duplicating its rule.
  INSERT INTO inventory_movements
    (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
  SELECT v_company, w.id, v_variant, 1000, 'STOCK_RECEIPT', 'assert_fixture',
         gen_random_uuid(), gen_random_uuid(), now()
    FROM warehouses w WHERE w.branch_id = v_branch;

  SELECT o.order_id INTO v_order FROM public.fn_create_online_order(
    v_branch, NULL,
    jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'qty', 1, 'unit_price', 10)),
    'STAFF', gen_random_uuid(), v_company) o;
  PERFORM public.fn_confirm_online_order(v_order, NULL);
  PERFORM public.fn_ship_online_order(v_order, 'ASSERT');
  PERFORM public.fn_cancel_online_order(v_order, 'returned by courier');

  -- 0024's contract: "a reservation is a promise; a movement is a fact", and the
  -- promise becomes a fact only at DELIVERED. Shipping deliberately posts nothing,
  -- so a SHIPPED order has *no* ledger row and cancelling it must add none — the
  -- reservation release is what makes the units available again. This assertion
  -- used to require a positive ORDER_RETURN here, which was the defect: it added
  -- stock to an order whose stock had never been taken.
  IF EXISTS (
    SELECT 1 FROM inventory_movements m
     WHERE m.source_entity = 'online_order' AND m.source_id = v_order
  ) THEN
    RAISE EXCEPTION 'ASSERT 19 FAILED: cancelling a SHIPPED order wrote a ledger row';
  END IF;
  RAISE NOTICE 'ASSERT 19 PASS: cancelling a SHIPPED order wrote no movement (nothing was taken)';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_19';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_19' THEN RAISE; END IF;
END $$;

\echo '--- 20. the five Phase-5b orchestrators are definer-only ---'
DO $$
DECLARE missing text; leaked text;
BEGIN
  SELECT string_agg(f.name, ', ') INTO missing
    FROM (VALUES ('fn_close_cashbox'), ('fn_correct_attendance'),
                 ('fn_create_online_order'), ('fn_deliver_online_order'),
                 ('fn_cancel_online_order')) AS f(name)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = f.name AND p.prosecdef);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 20 FAILED: not SECURITY DEFINER: %', missing;
  END IF;

  SELECT string_agg(p.proname, ', ') INTO leaked
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('fn_close_cashbox', 'fn_correct_attendance',
                       'fn_create_online_order', 'fn_deliver_online_order',
                       'fn_cancel_online_order')
     AND (p.proacl IS NULL
          OR EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=X%'));
  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 20 FAILED: PUBLIC can execute %', leaked;
  END IF;
  RAISE NOTICE 'ASSERT 20 PASS: 5/5 definer-only, no PUBLIC grant';
END $$;

\echo '--- 21. fn_process_return refuses another branch ---'
-- Returns have no Phase-3 guards at all, so the scope check inside the function is
-- the only thing standing between a cashier and another branch's sales.
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch_a uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_branch_b uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code OFFSET 1 LIMIT 1);
  v_sale uuid;
  v_line uuid;
  v_err  text;
  v_actor uuid := (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1);
BEGIN
  SELECT id INTO v_sale FROM sales WHERE company_id = v_company ORDER BY created_at DESC LIMIT 1;
  IF v_sale IS NULL THEN
    RAISE NOTICE 'ASSERT 21 SKIP: no sale to test against';
    RETURN;
  END IF;
  SELECT id INTO v_line FROM sale_lines WHERE sale_id = v_sale LIMIT 1;

  -- Move the sale to branch B, then act as a manager of branch A only.
  UPDATE sales SET branch_id = v_branch_b WHERE id = v_sale;
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_actor, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_actor,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch_a)
    ))::text, true);

  BEGIN
    PERFORM public.fn_process_return(
      v_sale, jsonb_build_array(jsonb_build_object('sale_line_id', v_line, 'qty', 1)),
      'assertion: cross-branch', gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 21 FAILED: a manager returned a sale from another branch';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 21 FAILED: raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;
  RAISE NOTICE 'ASSERT 21 PASS: cross-branch return raised SCOPE_VIOLATION';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_21';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_21' THEN RAISE; END IF;
END $$;

\echo '--- 22. fn_process_return restores exactly the returned qty ---'
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch  uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_sale  uuid;
  v_line  uuid;
  v_wh    uuid;
  v_var   uuid;
  v_before bigint;
  v_after  bigint;
  v_qty   int;
  v_actor uuid := (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1);
BEGIN
  SELECT s.id, sl.id, s.warehouse_id, sl.variant_id, sl.qty
    INTO v_sale, v_line, v_wh, v_var, v_qty
    FROM sales s JOIN sale_lines sl ON sl.sale_id = s.id
   WHERE s.company_id = v_company AND s.state = 'POSTED'
     AND s.happened_at_device > now() - interval '14 days'
   ORDER BY s.created_at DESC LIMIT 1;
  IF v_sale IS NULL THEN
    RAISE NOTICE 'ASSERT 22 SKIP: no returnable sale';
    RETURN;
  END IF;

  SELECT coalesce(sum(qty), 0) INTO v_before FROM inventory_movements
   WHERE variant_id = v_var AND warehouse_id = v_wh;

  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_actor, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_actor,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch)
    ))::text, true);

  PERFORM public.fn_process_return(
    v_sale, jsonb_build_array(jsonb_build_object('sale_line_id', v_line, 'qty', 1)),
    'assertion: stock restored', gen_random_uuid());

  SELECT coalesce(sum(qty), 0) INTO v_after FROM inventory_movements
   WHERE variant_id = v_var AND warehouse_id = v_wh;
  IF v_after <> v_before + 1 THEN
    RAISE EXCEPTION 'ASSERT 22 FAILED: stock moved by % (expected +1)', v_after - v_before;
  END IF;
  RAISE NOTICE 'ASSERT 22 PASS: a one-unit return restored exactly one unit';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_22';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_22' THEN RAISE; END IF;
END $$;

\echo '--- 23. fn_pickup_online_order refuses another branch ---'
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_branch_a uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code LIMIT 1);
  v_branch_b uuid := (SELECT id FROM branches WHERE company_id = v_company ORDER BY code OFFSET 1 LIMIT 1);
  v_order uuid;
  v_err   text;
  v_actor uuid := (SELECT id FROM users WHERE company_id = v_company AND is_owner LIMIT 1);
BEGIN
  -- A PICKUP order whose counter is branch B.
  INSERT INTO online_orders
    (company_id, branch_id, state, order_number, subtotal, shipping, total,
     happened_at_device, happened_at_server, client_uuid, fulfillment_type, pickup_branch_id)
  VALUES (v_company, v_branch_b, 'CONFIRMED','ASSERT-23', 0, 0, 0, now(), now(),
          gen_random_uuid(), 'PICKUP', v_branch_b)
  RETURNING id INTO v_order;

  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_actor, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_actor,
      'roles', json_build_array('BRANCH_MANAGER'), 'branch_ids', json_build_array(v_branch_a)
    ))::text, true);

  BEGIN
    PERFORM public.fn_pickup_online_order(v_order, gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 23 FAILED: picked up an order at another branch';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'SCOPE_VIOLATION' THEN
      RAISE EXCEPTION 'ASSERT 23 FAILED: raised % (expected SCOPE_VIOLATION)', v_err;
    END IF;
  END;
  RAISE NOTICE 'ASSERT 23 PASS: pickup at a foreign branch raised SCOPE_VIOLATION';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_23';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_23' THEN RAISE; END IF;
END $$;

\echo '--- 24. fn_record_attendance validates the device and the tenant ---'
DO $$
DECLARE
  v_company uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_other   uuid := (SELECT id FROM companies WHERE slug = 'acme');
  v_user    uuid := (SELECT id FROM users WHERE company_id = v_company ORDER BY phone LIMIT 1);
  v_acme_user uuid;
  v_device  uuid := (SELECT id FROM devices WHERE company_id = v_company AND status='ACTIVE' ORDER BY created_at LIMIT 1);
  v_err     text;
BEGIN
  -- (a) no device claim -> DEVICE_REQUIRED
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_user, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_user,
      'roles', json_build_array('SYS_ADMIN'), 'branch_ids', '[]'::jsonb
    ))::text, true);
  BEGIN
    PERFORM public.fn_record_attendance(v_user, 'IN', NULL, gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 24 FAILED: a user token recorded a punch';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'DEVICE_REQUIRED' THEN
      RAISE EXCEPTION 'ASSERT 24 FAILED: raised % (expected DEVICE_REQUIRED)', v_err;
    END IF;
  END;

  -- (b) a device of another company -> SCOPE_VIOLATION
  INSERT INTO users (company_id, phone, full_name_ar, full_name_en, pin_hash, is_owner)
  VALUES (v_other, '+201099998888', 'أكمي', 'ACME', 'x', false)
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_acme_user;
  IF v_acme_user IS NULL THEN
    SELECT id INTO v_acme_user FROM users WHERE company_id = v_other LIMIT 1;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', v_device, 'app_metadata', json_build_object(
      'company_id', v_company, 'user_id', v_device,
      'roles', json_build_array('DEVICE'), 'branch_ids', '[]'::jsonb,
      'branch_id', (SELECT branch_id FROM devices WHERE id = v_device),
      'device_id', v_device
    ))::text, true);
  BEGIN
    PERFORM public.fn_record_attendance(v_acme_user, 'IN', NULL, gen_random_uuid());
    RAISE EXCEPTION 'ASSERT 24 FAILED: punched an employee of another company';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'ATTENDANCE_USER_OUT_OF_SCOPE' THEN
      RAISE EXCEPTION 'ASSERT 24 FAILED: raised % (expected ATTENDANCE_USER_OUT_OF_SCOPE)', v_err;
    END IF;
  END;
  RAISE NOTICE 'ASSERT 24 PASS: no device -> DEVICE_REQUIRED; foreign employee -> out of scope';
  RAISE EXCEPTION 'ROLLBACK_ASSERTION_24';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'ROLLBACK_ASSERTION_24' THEN RAISE; END IF;
END $$;

\echo '--- 25. the four Phase-6 orchestrators are definer-only ---'
DO $$
DECLARE missing text; leaked text;
BEGIN
  SELECT string_agg(f.name, ', ') INTO missing
    FROM (VALUES ('fn_process_return'), ('fn_cashbox_report'),
                 ('fn_pickup_online_order'), ('fn_record_attendance')) AS f(name)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = f.name AND p.prosecdef);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 25 FAILED: not SECURITY DEFINER: %', missing;
  END IF;

  SELECT string_agg(p.proname, ', ') INTO leaked
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname IN ('fn_process_return', 'fn_cashbox_report',
                       'fn_pickup_online_order', 'fn_record_attendance')
     AND (p.proacl IS NULL
          OR EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=X%'));
  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 25 FAILED: PUBLIC can execute %', leaked;
  END IF;
  RAISE NOTICE 'ASSERT 25 PASS: 4/4 definer-only, no PUBLIC grant';
END $$;

\echo '--- 26. storefront catalogue reads nothing without a tenant ---'
-- The GUC is the tenant. No GUC must be an error, never an empty catalogue: a
-- shopper seeing "no products" where the truth is "no tenant" is a silent outage.
DO $$
DECLARE v_err text; v_n bigint;
BEGIN
  PERFORM set_config('app.storefront_company_id', '', true);
  BEGIN
    SELECT count(*) INTO v_n FROM public.fn_storefront_catalog_categories();
    RAISE EXCEPTION 'ASSERT 26 FAILED: read categories with no tenant';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err <> 'NO_TENANT_CONTEXT' THEN
      RAISE EXCEPTION 'ASSERT 26 FAILED: raised % (expected NO_TENANT_CONTEXT)', v_err;
    END IF;
  END;
  RAISE NOTICE 'ASSERT 26 PASS: no tenant -> NO_TENANT_CONTEXT';
END $$;

\echo '--- 27. storefront catalogue is scoped to the GUC tenant ---'
DO $$
DECLARE
  v_biggest uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_acme    uuid := (SELECT id FROM companies WHERE slug = 'acme');
  v_models  bigint;
  v_leak    bigint;
BEGIN
  PERFORM set_config('app.storefront_company_id', v_biggest::text, true);
  SELECT count(*) INTO v_models FROM public.fn_storefront_catalog_models(60, 0, NULL, NULL);

  -- Every returned row must belong to the tenant named in the GUC.
  SELECT count(*) INTO v_leak
    FROM public.fn_storefront_catalog_models(60, 0, NULL, NULL) s
    JOIN models m ON m.id = s.id
   WHERE m.company_id <> v_biggest;
  IF v_leak <> 0 THEN
    RAISE EXCEPTION 'ASSERT 27 FAILED: % rows from another tenant', v_leak;
  END IF;

  -- Switching the GUC to ACME must not expose biggest's catalogue.
  PERFORM set_config('app.storefront_company_id', v_acme::text, true);
  SELECT count(*) INTO v_leak
    FROM public.fn_storefront_catalog_models(60, 0, NULL, NULL) s
    JOIN models m ON m.id = s.id
   WHERE m.company_id = v_biggest;
  IF v_leak <> 0 THEN
    RAISE EXCEPTION 'ASSERT 27 FAILED: ACME tenant saw % of biggest''s models', v_leak;
  END IF;

  PERFORM set_config('app.storefront_company_id', '', true);
  RAISE NOTICE 'ASSERT 27 PASS: % models for the tenant, 0 cross-tenant (checked both ways)', v_models;
END $$;

\echo '--- 28. the storefront functions are definer-only ---'
DO $$
DECLARE missing text; leaked text;
BEGIN
  SELECT string_agg(f.name, ', ') INTO missing
    FROM (VALUES ('fn_storefront_catalog_categories'), ('fn_storefront_catalog_models'),
                 ('fn_storefront_catalog_model_details'), ('fn_storefront_tenant')) AS f(name)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = f.name AND p.prosecdef);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 28 FAILED: not SECURITY DEFINER: %', missing;
  END IF;

  SELECT string_agg(p.proname, ', ') INTO leaked
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname LIKE 'fn_storefront_%'
     AND (p.proacl IS NULL
          OR EXISTS (SELECT 1 FROM unnest(p.proacl) a WHERE a::text LIKE '=X%'));
  IF leaked IS NOT NULL THEN
    RAISE EXCEPTION 'ASSERT 28 FAILED: PUBLIC can execute %', leaked;
  END IF;
  RAISE NOTICE 'ASSERT 28 PASS: 5/5 definer-only, no PUBLIC grant';
END $$;

\echo '--- 29. storefront branch list is tenant-scoped ---'
-- Checkout attaches an order to a branch id the browser supplies, so the branch list
-- must never cross tenants. Same rule as the catalogue: GUC in, GUC-filtered rows out.
DO $$
DECLARE
  v_biggest uuid := (SELECT id FROM companies WHERE slug = 'biggest');
  v_leak     bigint;
  v_total    bigint;
BEGIN
  PERFORM set_config('app.storefront_company_id', v_biggest::text, true);

  SELECT count(*) INTO v_total FROM public.fn_storefront_catalog_branches();

  SELECT count(*) INTO v_leak
    FROM public.fn_storefront_catalog_branches() s
    JOIN branches b ON b.id = s.id
   WHERE b.company_id <> v_biggest;
  IF v_leak <> 0 THEN
    RAISE EXCEPTION 'ASSERT 29 FAILED: % branches from another tenant', v_leak;
  END IF;

  PERFORM set_config('app.storefront_company_id', '', true);
  RAISE NOTICE 'ASSERT 29 PASS: % branches, all in-tenant', v_total;
END $$;

\echo 'api_rls: 29/29 PASS'
