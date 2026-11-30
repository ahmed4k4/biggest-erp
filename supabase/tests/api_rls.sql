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

\echo 'api_rls: 8 assertions'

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

\echo 'api_rls: 8/8 PASS'
