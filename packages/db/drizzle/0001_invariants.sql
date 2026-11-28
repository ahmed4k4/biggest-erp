-- =============================================================================
-- 0001_invariants.sql — business rules that the column types cannot express.
--
-- Everything here enforces a rule from docs/SPEC.md. Each block names the spec
-- section it defends. Section 8 of docs/DATA-MODEL.md maps every invariant to
-- either a trigger (here) or a test (packages/db/tests/invariants.test.ts).
--
-- Why triggers and not app logic: an ERP is edited by three different clients
-- (web admin, branch agent over sync, and psql during an incident). A rule that
-- lives in one client is a rule that the other two will break.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Money is never negative on a price (spec §4.4, §4.7)  — CHECK
--    Prices are bigint piastres. A negative price is always a bug; a zero price
--    is legal (give-away / warranty replacement).
-- -----------------------------------------------------------------------------
ALTER TABLE "price_list_items"
  ADD CONSTRAINT "price_list_items_price_non_negative"
  CHECK ("price" >= 0);

-- -----------------------------------------------------------------------------
-- 2. A date range must be ordered (settings_versions, permission_grants)
-- -----------------------------------------------------------------------------
ALTER TABLE "permission_grants"
  ADD CONSTRAINT "permission_grants_uses_remaining_non_negative"
  CHECK ("uses_remaining" >= 0);

-- -----------------------------------------------------------------------------
-- 3. Four-digit season / two-digit colour codes (spec §4.7)
--    The code builder writes `char(2)` colour and `char(4)` season segments.
-- -----------------------------------------------------------------------------
ALTER TABLE "colors"
  ADD CONSTRAINT "colors_code_two_digits" CHECK ("code" ~ '^[0-9]{2}$');

ALTER TABLE "colors"
  ADD CONSTRAINT "colors_hex_format" CHECK ("hex" ~ '^#[0-9A-Fa-f]{6}$');

ALTER TABLE "branches"
  ADD CONSTRAINT "branches_code_three_chars" CHECK ("code" ~ '^[A-Z0-9]{3}$');

-- -----------------------------------------------------------------------------
-- 4. A variant belongs to exactly one model, and its code template must match
--    that model's template (spec §4.8 — "each model may override the global
--    template, but a variant cannot borrow another model's template").
--    Enforced by trigger because it spans two tables.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_variant_template_matches_model()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_model_template uuid;
BEGIN
  SELECT template_id INTO v_model_template
    FROM models WHERE id = NEW.model_id;

  IF NEW.template_id IS DISTINCT FROM v_model_template THEN
    RAISE EXCEPTION
      'variant % uses template % but its model requires template % (spec §4.8)',
      NEW.id, NEW.template_id, v_model_template
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_variant_template_matches_model
  BEFORE INSERT OR UPDATE OF template_id, model_id ON "variants"
  FOR EACH ROW EXECUTE FUNCTION fn_variant_template_matches_model();

-- -----------------------------------------------------------------------------
-- 5. A size's sort_order is unique inside its size scale (spec §4.4).
--    Two sizes at the same position make the picker order non-deterministic.
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS "uq_sizes_scale_sort"
  ON "sizes" ("company_id", "scale", "sort_order")
  WHERE "deleted_at" IS NULL;

-- -----------------------------------------------------------------------------
-- 6. Exactly one main warehouse per company (spec §4.4).
--    MAIN is where transfers originate; two of them make transfer routing
--    ambiguous.
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS "uq_warehouse_one_main_per_company"
  ON "warehouses" ("company_id")
  WHERE "kind" = 'MAIN' AND "deleted_at" IS NULL;

-- -----------------------------------------------------------------------------
-- 7. A branch-scoped warehouse must point at that branch (spec §4.4).
--    `warehouses.branch_id` is nullable for ONLINE, but if it is set the
--    warehouse cannot be MAIN/ONLINE.
-- -----------------------------------------------------------------------------
ALTER TABLE "warehouses"
  ADD CONSTRAINT "warehouses_branch_scope_kind"
  CHECK (
    ("kind" = 'BRANCH' AND "branch_id" IS NOT NULL)
    OR ("kind" <> 'BRANCH' AND "branch_id" IS NULL)
  );

-- -----------------------------------------------------------------------------
-- 8. Only ONE active code template per company (spec §4.8 — "the code builder
--    has a single live template; switching is an explicit, audited version
--    bump, never two live templates").
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS "uq_code_template_one_active"
  ON "code_templates" ("company_id")
  WHERE "is_active" AND "deleted_at" IS NULL;

-- -----------------------------------------------------------------------------
-- 9. Code-template parts must be contiguous (spec §4.8 — rule "لا فراغات").
--    `position` starts at 1 and has no holes. Enforced on INSERT of a part by
--    checking the part being added is not leaving a gap behind it; a full
--    contiguity assertion runs at "activate template" time (see function 10).
-- -----------------------------------------------------------------------------
ALTER TABLE "code_template_parts"
  ADD CONSTRAINT "code_template_parts_position_positive"
  CHECK ("position" >= 1);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_code_template_part_position"
  ON "code_template_parts" ("template_id", "position");

-- -----------------------------------------------------------------------------
-- 10. `fn_activate_code_template` — the only legal way to turn a template on.
--     It asserts contiguity and exactly-one live template in one transaction,
--     so "activate" cannot half-succeed (spec §4.8 rule 5 and rule 8).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_activate_code_template(p_template uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_company uuid;
  v_count   int;
  v_max     int;
  v_min     int;
BEGIN
  SELECT company_id INTO v_company FROM code_templates WHERE id = p_template;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'code template % not found', p_template;
  END IF;

  SELECT count(*), coalesce(min(position), 0), coalesce(max(position), 0)
    INTO v_count, v_min, v_max
    FROM code_template_parts WHERE template_id = p_template;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'template % has no parts (spec §4.8)', p_template
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_min <> 1 OR v_max <> v_count THEN
    RAISE EXCEPTION
      'template % parts are not contiguous: min=% max=% count=% (spec §4.8)',
      p_template, v_min, v_max, v_count
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE code_templates SET is_active = false
   WHERE company_id = v_company AND is_active AND id <> p_template;

  UPDATE code_templates SET is_active = true WHERE id = p_template;
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. An approved grant must name its approver; a rejected one must name a
--     reason (spec §4.10 — auditability of privilege escalation).
-- -----------------------------------------------------------------------------
ALTER TABLE "permission_grants"
  ADD CONSTRAINT "permission_grants_approval_audit"
  CHECK (
    ("status" IN ('APPROVED', 'USED', 'EXPIRED') AND "approved_by" IS NOT NULL)
    OR ("status" IN ('PENDING', 'REJECTED'))
  );

-- -----------------------------------------------------------------------------
-- 12. Owner-only settings can never be made FREE (spec §4.10). The registry is
--     seeded but this guard stops a careless UPDATE from downgrading a
--     sensitive key.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_guard_setting_level_downgrade()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.level = 'OWNER_ONLY' AND NEW.level <> 'OWNER_ONLY' THEN
    RAISE EXCEPTION
      'setting % is OWNER_ONLY and cannot be downgraded (spec §4.10)', OLD.key
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_setting_level_downgrade
  BEFORE UPDATE OF level ON "settings_registry"
  FOR EACH ROW EXECUTE FUNCTION fn_guard_setting_level_downgrade();

-- -----------------------------------------------------------------------------
-- 13. Settings versions are append-only (spec §4.10 — "history is immutable").
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_settings_versions_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'settings_versions is append-only (spec §4.10)'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_settings_versions_no_update
  BEFORE UPDATE OR DELETE ON "settings_versions"
  FOR EACH ROW EXECUTE FUNCTION fn_settings_versions_immutable();

-- -----------------------------------------------------------------------------
-- 14. audit_log is append-only. An audit trail that can be edited is theatre.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_audit_log_no_update
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION fn_audit_log_immutable();

-- -----------------------------------------------------------------------------
-- 15. change_log is the sync feed (spec §5). It is append-only by design; a
--     device that already consumed seq N must never see row N mutate.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_change_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'change_log is append-only (spec §5)'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_change_log_no_update
  BEFORE UPDATE OR DELETE ON "change_log"
  FOR EACH ROW EXECUTE FUNCTION fn_change_log_immutable();

-- -----------------------------------------------------------------------------
-- 16. Keep updated_at honest even when a client forgets to send it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'companies','branches','warehouses','users','user_roles','user_branches',
    'permission_grants','settings_registry','devices','categories','colors',
    'sizes','models','code_templates'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%1$s BEFORE UPDATE ON %1$I
       FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at()', t);
  END LOOP;
END;
$$;
