-- =============================================================================
-- tests/_assert.sql — a minimal assertion harness so the SQL tests need no
-- extension (pgTAP is not installed in the disposable container, and adding it
-- would make the tests depend on a package the target Postgres image lacks).
--
-- Usage: `SELECT _ok(condition, 'name')` or `SELECT _eq(actual, expected, 'name')`.
-- A failed assertion raises, so `psql -v ON_ERROR_STOP=1` stops the run with a
-- non-zero exit — exactly what CI needs.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS test;

-- The RLS suite runs as `authenticated`/`anon`, so they must be able to call
-- the assertion helpers.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA test TO authenticated, anon, app_role;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO authenticated, anon, app_role;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION test.ok(p_cond boolean, p_name text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF NOT coalesce(p_cond, false) THEN
    RAISE EXCEPTION 'ASSERTION FAILED: %', p_name;
  END IF;
  RETURN 'PASS  ' || p_name;
END;
$$;

CREATE OR REPLACE FUNCTION test.eq(p_actual anyelement, p_expected anyelement, p_name text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'ASSERTION FAILED: % (actual %, expected %)', p_name, p_actual, p_expected;
  END IF;
  RETURN 'PASS  ' || p_name;
END;
$$;

/*
 * test.raises(sql, expected_sqlstate, name) — run `sql` and require it to fail
 * with the given SQLSTATE. This is how a trigger test proves the rule FIRES
 * rather than that it happens to be satisfied.
 */
CREATE OR REPLACE FUNCTION test.raises(p_sql text, p_state text, p_name text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'ASSERTION FAILED: % (raised % — %, expected %)',
        p_name, SQLSTATE, SQLERRM, p_state;
    END IF;
    RETURN 'PASS  ' || p_name;
  END;
  RAISE EXCEPTION 'ASSERTION FAILED: % (statement unexpectedly succeeded)', p_name;
END;
$$;
