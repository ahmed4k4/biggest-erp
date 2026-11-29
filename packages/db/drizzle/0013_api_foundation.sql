-- =============================================================================
-- 0013_api_foundation.sql
--
--   1. refresh_tokens — hashed, rotatable session credentials (D-48).
--   2. change_log population — the Phase-3 tables that never wrote to it.
--   3. Grants for the Worker's connection role.
--
-- The change_log gap is the important one. Phase 2 added `change_log` as the
-- device sync feed, but nothing ever inserted into it: every trigger that should
-- have written a change row was missing. A device pulling the feed therefore
-- received nothing, forever. This migration is what makes sync real (D-50).
-- =============================================================================

-- ── 1. refresh_tokens ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "refresh_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  /** SHA-256 of the opaque token. The token itself is never stored. */
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "user_agent" text,
  "ip" inet,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "refresh_tokens_company_id_fk"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE restrict,
  CONSTRAINT "refresh_tokens_user_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade
);

CREATE UNIQUE INDEX IF NOT EXISTS "refresh_tokens_hash_uq" ON "refresh_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "refresh_tokens_user_idx" ON "refresh_tokens" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "refresh_tokens_company_idx" ON "refresh_tokens" ("company_id");
-- "live sessions for this user" — the logout-all path.
CREATE INDEX IF NOT EXISTS "refresh_tokens_live_idx"
  ON "refresh_tokens" ("user_id") WHERE "revoked_at" IS NULL;

ALTER TABLE "refresh_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_tokens" FORCE ROW LEVEL SECURITY;

-- A user sees and revokes only their own sessions; an owner/admin may audit all.
DROP POLICY IF EXISTS refresh_tokens_select ON public.refresh_tokens;
CREATE POLICY refresh_tokens_select ON public.refresh_tokens
  FOR SELECT TO authenticated
  USING (
    NOT is_device()
    AND can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR user_id = current_user_id())
  );

DROP POLICY IF EXISTS refresh_tokens_write ON public.refresh_tokens;
CREATE POLICY refresh_tokens_write ON public.refresh_tokens
  FOR ALL TO authenticated
  USING (
    NOT is_device()
    AND can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR user_id = current_user_id())
  )
  WITH CHECK (
    NOT is_device()
    AND can_see_company(company_id)
    AND (is_owner() OR is_sys_admin() OR user_id = current_user_id())
  );

-- ── 2. change_log population ─────────────────────────────────────────────────
-- One generic trigger function, attached to every business table that a device
-- must learn about. `to_jsonb(NEW)` minus the sensitive columns is the payload;
-- branch_scope narrows a change to the branches allowed to see it.
--
-- Why one function and not thirteen: the shape is identical, and a single
-- implementation is a single place to review for leaks.

CREATE OR REPLACE FUNCTION fn_emit_change_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row      jsonb;
  v_id       uuid;
  v_branch   uuid;
  v_company  uuid;
  v_op       text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_id  := OLD.id;
    v_op  := 'DELETE';
  ELSIF TG_OP = 'UPDATE' THEN
    v_row := to_jsonb(NEW);
    v_id  := NEW.id;
    v_op  := 'UPDATE';
  ELSE
    v_row := to_jsonb(NEW);
    v_id  := NEW.id;
    v_op  := 'INSERT';
  END IF;

  -- Never let a credential reach a device.
  v_row := v_row - 'password_hash' - 'pin_hash' - 'two_factor_secret' - 'token_hash';

  v_company := (v_row ->> 'company_id')::uuid;

  -- branch_scope: a table with branch_id scopes to that branch; a table with
  -- warehouse_id scopes to the warehouse's branch; otherwise company-wide (NULL).
  IF v_row ? 'branch_id' AND (v_row ->> 'branch_id') IS NOT NULL THEN
    v_branch := (v_row ->> 'branch_id')::uuid;
  ELSIF v_row ? 'warehouse_id' AND (v_row ->> 'warehouse_id') IS NOT NULL THEN
    SELECT b.id INTO v_branch
      FROM warehouses w JOIN branches b ON b.id = w.branch_id
     WHERE w.id = (v_row ->> 'warehouse_id')::uuid;
  END IF;

  -- A sync echo must not feed itself: change_log rows are not re-logged.
  INSERT INTO change_log (company_id, entity, entity_id, op, payload, branch_scope)
  VALUES (
    v_company,
    TG_TABLE_NAME,
    v_id::text,
    v_op::change_op,
    v_row,
    CASE WHEN v_branch IS NULL THEN NULL ELSE ARRAY[v_branch] END
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Attach to every Phase-3 table that was not already covered.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'inventory_movements','sales','sale_lines','transfers','transfer_lines',
    'return_documents','return_lines','online_orders','online_order_lines',
    'cash_movements','expenses','attendance_events','customers'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_changelog_%1$s ON %1$I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_changelog_%1$s
         AFTER INSERT OR UPDATE OR DELETE ON %1$I
         FOR EACH ROW EXECUTE FUNCTION fn_emit_change_log()', t);
  END LOOP;
END;
$$;

-- ── 3. Worker connection grants ──────────────────────────────────────────────
-- The Worker connects as the database owner (the migrations' role). The owner
-- must be able to SET ROLE authenticated (D-44), and must be able to run the
-- change-log function as a DEFINER.
DO $$
BEGIN
  EXECUTE 'GRANT authenticated, anon TO postgres';
  EXECUTE 'GRANT EXECUTE ON FUNCTION fn_emit_change_log() TO authenticated, anon';
EXCEPTION WHEN OTHERS THEN
  -- The local container's owner is `postgres`; a differently-named owner simply
  -- skips this and relies on being the superuser.
  RAISE NOTICE 'grant to postgres skipped: %', SQLERRM;
END;
$$;

-- New tables pick up the standard client grants.
SELECT grant_app_role();
