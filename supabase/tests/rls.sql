-- =============================================================================
-- tests/rls.sql — the six Phase-2 §5.D assertions, run as `app_role` (which is
-- NOT a superuser and does NOT bypass RLS; see 0004_roles.sql).
--
--   a. cross-company SELECT returns 0 on models and variants
--   b. cross-branch INSERT fails on a branch-scoped table
--   c. SYS_SUPER_ADMIN sees both companies
--   d. anon SELECT is 0 on every table
--   e. DEVICE cannot read users or permission_grants
--   f. UPDATE on variant_code_links fails for every role
--
-- The seed creates BIGGEST and a second tenant (ACME) with one branch, so
-- "cross-company" and "cross-branch" are real, not simulated.
--
-- Run:  psql -v ON_ERROR_STOP=1 -f supabase/tests/_assert.sql \
--               -f supabase/tests/rls.sql
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- Fixtures read as the owner, before switching role. -------------------------
DO $$
DECLARE
  v_big   uuid;
  v_acme  uuid;
  v_user  uuid;
  v_branch_b uuid;   -- CAI-B, a branch the caller is NOT assigned to
  v_branch_a uuid;   -- CAI-A, assigned
  v_wh    uuid;
BEGIN
  SELECT id INTO v_big  FROM companies WHERE slug = 'biggest';
  SELECT id INTO v_acme FROM companies WHERE slug = 'acme';

  IF v_acme IS NULL THEN
    INSERT INTO companies (name_ar, name_en, slug)
    VALUES ('أكمي', 'ACME', 'acme') RETURNING id INTO v_acme;
    INSERT INTO models (company_id, code, name_ar, name_en, category_id, sale_price)
    SELECT v_acme, '9001', 'موديل أكمي', 'ACME model', id, 100000
      FROM (SELECT id FROM categories WHERE company_id = v_big LIMIT 1) c;
  END IF;

  SELECT id INTO v_branch_a FROM branches WHERE company_id = v_big ORDER BY code LIMIT 1;
  SELECT id INTO v_branch_b FROM branches WHERE company_id = v_big AND id <> v_branch_a ORDER BY code LIMIT 1;
  SELECT id INTO v_user FROM users WHERE company_id = v_big ORDER BY phone LIMIT 1;

  PERFORM set_config('test.big', v_big::text, true);
  PERFORM set_config('test.acme', v_acme::text, true);
  PERFORM set_config('test.user', v_user::text, true);
  PERFORM set_config('test.branch_a', v_branch_a::text, true);
  PERFORM set_config('test.branch_b', v_branch_b::text, true);
END;
$$;

-- Become a normal application client. ----------------------------------------
SET LOCAL ROLE app_role;
SET LOCAL ROLE authenticated;

-- ── a. cross-company SELECT returns 0 on models and variants ────────────────
DO $$
DECLARE
  v_acme uuid := current_setting('test.acme')::uuid;
  v_big  uuid := current_setting('test.big')::uuid;
  v_n    int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('app_metadata', json_build_object(
      'company_id', v_big, 'user_id', null, 'role', 'SYS_ADMIN'))::text, true);

  SELECT count(*) INTO v_n FROM models WHERE company_id = v_acme;
  RAISE NOTICE '%', test.eq(v_n, 0, 'RLS a: cross-company SELECT on models returns 0');

  SELECT count(*) INTO v_n FROM variants WHERE company_id = v_acme;
  RAISE NOTICE '%', test.eq(v_n, 0, 'RLS a: cross-company SELECT on variants returns 0');

  SELECT count(*) INTO v_n FROM models WHERE company_id = v_big;
  RAISE NOTICE '%', test.ok(v_n > 0, 'RLS a: same-company SELECT on models is non-zero');
END;
$$;

-- ── b. cross-branch INSERT fails on a branch-scoped table ───────────────────
DO $$
DECLARE
  v_big uuid := current_setting('test.big')::uuid;
  v_other uuid := current_setting('test.branch_b')::uuid;
  v_own   uuid := current_setting('test.branch_a')::uuid;
  v_failed boolean := false;
BEGIN
  -- A branch manager scoped to CAI-A only.
  PERFORM set_config('request.jwt.claims',
    json_build_object('app_metadata', json_build_object(
      'company_id', v_big, 'role', 'BRANCH_MANAGER',
      'branch_ids', json_build_array(v_own)))::text, true);

  BEGIN
    INSERT INTO warehouses (company_id, branch_id, kind, code, name_ar, name_en)
    VALUES (v_big, v_other, 'BRANCH', 'XB1', 'مخزن', 'Cross branch');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;

  RAISE NOTICE '%', test.ok(v_failed, 'RLS b: cross-branch INSERT on warehouses is refused');

  -- The same insert for the caller's own branch succeeds.
  INSERT INTO warehouses (company_id, branch_id, kind, code, name_ar, name_en)
  VALUES (v_big, v_own, 'BRANCH', 'XA1', 'مخزن', 'Own branch');
  RAISE NOTICE '%', test.ok(true, 'RLS b: INSERT on the caller''s own branch succeeds');
END;
$$;

-- ── c. SYS_SUPER_ADMIN sees both companies ─────────────────────────────────
DO $$
DECLARE
  v_acme uuid := current_setting('test.acme')::uuid;
  v_big  uuid := current_setting('test.big')::uuid;
  v_companies int;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('app_metadata', json_build_object(
      'company_id', v_big, 'role', 'SYS_SUPER_ADMIN'))::text, true);

  SELECT count(DISTINCT company_id) INTO v_companies
    FROM (SELECT company_id FROM models) m;

  RAISE NOTICE '%', test.ok(v_companies >= 2,
    'RLS c: SYS_SUPER_ADMIN sees models from both companies');

  PERFORM set_config('request.jwt.claims',
    json_build_object('app_metadata', json_build_object(
      'company_id', v_big, 'role', 'SYS_ADMIN'))::text, true);

  SELECT count(*) INTO v_companies FROM models WHERE company_id = v_acme;
  RAISE NOTICE '%', test.eq(v_companies, 0,
    'RLS c: SYS_ADMIN does NOT see another company''s models');
END;
$$;

-- ── d. anon SELECT is 0 on every table ─────────────────────────────────────
SET LOCAL ROLE anon;
DO $$
DECLARE
  t record;
  v_n int;
  v_total int := 0;
  v_failures text := '';
BEGIN
  PERFORM set_config('request.jwt.claims', '{}', true);

  FOR t IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', t.tablename) INTO v_n;
    IF v_n <> 0 THEN
      v_failures := v_failures || format(' %s=%s', t.tablename, v_n);
    END IF;
    v_total := v_total + 1;
  END LOOP;

  RAISE NOTICE '%', test.eq(v_failures, '',
    format('RLS d: anon SELECT is 0 on every public table (%s tables)', v_total));
END;
$$;

SET LOCAL ROLE authenticated;

-- ── e. DEVICE cannot read users or permission_grants ───────────────────────
DO $$
DECLARE
  v_big uuid := current_setting('test.big')::uuid;
  v_n int;
  v_users_failed boolean := false;
  v_grants_failed boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('app_metadata', json_build_object(
      'company_id', v_big, 'role', 'DEVICE'))::text, true);

  SELECT count(*) INTO v_n FROM users;
  RAISE NOTICE '%', test.eq(v_n, 0, 'RLS e: DEVICE reads 0 rows from users');

  SELECT count(*) INTO v_n FROM permission_grants;
  RAISE NOTICE '%', test.eq(v_n, 0, 'RLS e: DEVICE reads 0 rows from permission_grants');

  -- The positive control: a device can read the catalogue.
  SELECT count(*) INTO v_n FROM models;
  RAISE NOTICE '%', test.ok(v_n > 0, 'RLS e: DEVICE can still read the catalogue');
END;
$$;

-- ── f. UPDATE on variant_code_links fails for every role ───────────────────
DO $$
DECLARE
  r text;
  v_big uuid := current_setting('test.big')::uuid;
  v_failed boolean;
  v_rows int;
BEGIN
  FOREACH r IN ARRAY ARRAY[
    'SYS_SUPER_ADMIN','SYS_ADMIN','BRANCH_MANAGER','WAREHOUSE_KEEPER','CASHIER','DEVICE'
  ] LOOP
    PERFORM set_config('request.jwt.claims',
      json_build_object('app_metadata', json_build_object(
        'company_id', v_big, 'role', r))::text, true);

    -- Default-deny can express itself two ways: no UPDATE policy means either an
    -- insufficient_privilege error, or a policy whose USING clause matches zero
    -- rows. Both leave every printed code untouched, which is the invariant.
    v_failed := false;
    BEGIN
      UPDATE variant_code_links SET raw_code = 'X';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows > 0 THEN
        v_failed := false;
      ELSE
        v_failed := true;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_failed := true;
    END;
    RAISE NOTICE '%', test.ok(v_failed,
      format('RLS f: UPDATE on variant_code_links is refused for %s', r));
  END LOOP;
END;
$$;

ROLLBACK;
