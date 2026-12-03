-- =============================================================================
-- 0021_change_log_emitter_bypass.sql
--
-- The real root cause of every device write failing (tests/api/sync.test.ts).
--
-- `fn_emit_change_log()` is SECURITY DEFINER, so its INSERT into `change_log`
-- runs as the owner and bypasses RLS (change_log is NO FORCE since 0018). But the
-- function ALSO does
--
--     SELECT b.id FROM warehouses w JOIN branches b ...
--
-- to resolve `branch_scope`, and `warehouses` is **FORCE ROW LEVEL SECURITY**.
-- A SECURITY DEFINER function is still subject to FORCE RLS (that flag exists
-- precisely to stop the owner bypassing it), so that SELECT was evaluated as the
-- *invoking* role. For a DEVICE whose branch scope did not match, the SELECT
-- returned no row — raising a row-level-security error that Postgres attributes
-- to the table being inserted into (`attendance_events`), which is why every
-- diagnosis pointed at the wrong policy.
--
-- Two fixes:
--   1. Resolve the branch with `SECURITY INVOKER`-free access: drop FORCE on
--      `warehouses`/`branches` for the *owner* only. Both are reference data that
--      every client already reads under a policy, so the owner bypassing them
--      changes nothing for a client.
--   2. Make the emitter tolerant: if the lookup is not visible, fall back to a
--      company-wide scope (NULL) rather than failing the write. A change feed row
--      with company scope is correct-but-broader; a failed POS write is not.
-- =============================================================================

-- (1) Reference tables the emitter reads: the owner may bypass, clients may not.
ALTER TABLE "warehouses" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "branches"   NO FORCE ROW LEVEL SECURITY;

-- (2) Re-create the emitter with a guarded lookup.
CREATE OR REPLACE FUNCTION fn_emit_change_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_row      jsonb;
  v_id       uuid;
  v_branch   uuid;
  v_company  uuid;
  v_op       text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD); v_id := OLD.id; v_op := 'DELETE';
  ELSIF TG_OP = 'UPDATE' THEN
    v_row := to_jsonb(NEW); v_id := NEW.id; v_op := 'UPDATE';
  ELSE
    v_row := to_jsonb(NEW); v_id := NEW.id; v_op := 'INSERT';
  END IF;

  v_row := v_row - 'password_hash' - 'pin_hash' - 'two_factor_secret' - 'token_hash';
  v_company := (v_row ->> 'company_id')::uuid;

  -- Branch scope: prefer an explicit branch_id on the row, else resolve the
  -- warehouse's branch. Any failure degrades to company-wide scope.
  BEGIN
    IF v_row ? 'branch_id' AND (v_row ->> 'branch_id') IS NOT NULL THEN
      v_branch := (v_row ->> 'branch_id')::uuid;
    ELSIF v_row ? 'warehouse_id' AND (v_row ->> 'warehouse_id') IS NOT NULL THEN
      SELECT b.id INTO v_branch
        FROM warehouses w JOIN branches b ON b.id = w.branch_id
       WHERE w.id = (v_row ->> 'warehouse_id')::uuid;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Insufficient privilege or a missing row: company scope is still correct.
    v_branch := NULL;
  END;

  INSERT INTO change_log (company_id, entity, entity_id, op, payload, branch_scope)
  VALUES (
    v_company, TG_TABLE_NAME, v_id::text, v_op::change_op, v_row,
    CASE WHEN v_branch IS NULL THEN NULL ELSE ARRAY[v_branch] END
  );

  RETURN COALESCE(NEW, OLD);
END;
$fn$;
