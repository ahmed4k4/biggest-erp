-- =============================================================================
-- 0001_invariants.sql — the five code-template invariants of Phase 2 §5.C,
-- plus the structural checks that the column types cannot express.
--
-- Every block names the spec section it defends. DATA-MODEL.md §7 maps each
-- invariant to the trigger/index here AND to the assertion that proves it in
-- supabase/tests/invariants.sql.
--
-- Why triggers and not app logic: an ERP is written by three clients (web admin,
-- branch agent over sync, psql during an incident). A rule that lives in one
-- client is a rule the other two break.
--
-- Depends on: 0000 (tables), 0002 (bigint money, customers, part_codes).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper: the current template for a company.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_current_template(p_company uuid)
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT id FROM code_templates
   WHERE company_id = p_company AND is_current AND deleted_at IS NULL
   LIMIT 1;
$$;

-- -----------------------------------------------------------------------------
-- Helper: canonical form of a value for comparison (mirrors charset.ts).
--   `A` is case-sensitive; `N` and `AN` are case-insensitive.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_canonical(p_value text, p_charset "code_part_charset")
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_charset = 'A' THEN p_value ELSE upper(p_value) END;
$$;

-- -----------------------------------------------------------------------------
-- Helper: rebuild the code a template produces for a (model, colour, size).
--
-- Returns NULL when the template cannot produce a code for the given inputs
-- (a missing value, or a SEASON/CATEGORY part the caller did not supply). The
-- caller decides whether NULL is a rejection or a pass.
--
-- This is the single source of truth for "what should the sku be", used by
-- invariant 1 and by the preview/audit queries.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_build_variant_code(
  p_company uuid,
  p_model   text,
  p_color   text,
  p_size    text
)
RETURNS text
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_template uuid := fn_current_template(p_company);
  v_sep      text;
  v_out      text := '';
  v_part     record;
  v_raw      text;
  v_canon    text;
  v_pad      text;
  v_padded   text;
  v_expected text;
BEGIN
  IF v_template IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT separator INTO v_sep FROM code_templates WHERE id = v_template;

  FOR v_part IN
    SELECT position, kind, charset, length_min, length_max, pad, separator_before
      FROM code_template_parts
     WHERE template_id = v_template
     ORDER BY position
  LOOP
    v_raw := CASE v_part.kind
               WHEN 'MODEL' THEN p_model
               WHEN 'COLOR' THEN p_color
               WHEN 'SIZE'  THEN p_size
               ELSE NULL
             END;

    IF v_raw IS NULL THEN
      -- SEASON / CATEGORY are not derivable from a variant row.
      RETURN NULL;
    END IF;

    v_canon := fn_canonical(v_raw, v_part.charset);
    v_expected := v_canon;

    SELECT fn_canonical(v.code, v_part.charset) INTO v_canon
      FROM code_template_values v
     WHERE v.template_id = v_template
       AND v.part_position = v_part.position
       AND fn_canonical(v.code, v_part.charset) = fn_canonical(v_raw, v_part.charset)
     LIMIT 1;

    IF v_canon IS NULL THEN
      RETURN NULL;
    END IF;

    v_pad := coalesce(v_part.pad, '');
    v_padded := v_expected;
    IF v_pad <> '' AND length(v_padded) < v_part.length_min THEN
      v_padded := lpad(v_padded, v_part.length_min, v_pad);
    END IF;

    IF v_part.position > (SELECT min(position) FROM code_template_parts WHERE template_id = v_template) THEN
      v_out := v_out || coalesce(v_part.separator_before, v_sep);
    END IF;
    v_out := v_out || v_padded;
  END LOOP;

  RETURN v_out;
END;
$$;

-- =============================================================================
-- INVARIANT 1 — trg_validate_variant_sku
--   variants.sku must equal the code produced by the CURRENT template for
--   (model, colour, size). Enforced BEFORE INSERT/UPDATE so a bad row never
--   lands, on every writer including the sync path.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_validate_variant_sku()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_model_code text;
  v_color_code text;
  v_size_code  text;
  v_expected   text;
BEGIN
  SELECT code INTO v_model_code FROM models  WHERE id = NEW.model_id;
  SELECT code INTO v_color_code FROM colors  WHERE id = NEW.color_id;
  SELECT code INTO v_size_code  FROM sizes   WHERE id = NEW.size_id;

  v_expected := fn_build_variant_code(
    NEW.company_id, btrim(v_model_code), btrim(v_color_code), btrim(v_size_code)
  );

  IF v_expected IS NULL THEN
    RAISE EXCEPTION
      'variant sku cannot be derived: no current template value for (model %, colour %, size %) (spec §4.8)',
      v_model_code, v_color_code, v_size_code
      USING ERRCODE = 'check_violation';
  END IF;

  IF btrim(NEW.sku) <> v_expected THEN
    RAISE EXCEPTION
      'variant sku "%" must equal "%" produced by the current template (spec §4.8 invariant 1)',
      btrim(NEW.sku), v_expected
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_variant_sku
  BEFORE INSERT OR UPDATE OF sku, model_id, color_id, size_id ON "variants"
  FOR EACH ROW EXECUTE FUNCTION fn_validate_variant_sku();

-- =============================================================================
-- INVARIANT 2 — trg_require_active_value
--   A variants INSERT (or sku change) that resolves to a code_template_value
--   with is_active = false is rejected. Historical rows keep parsing because
--   parseCode reads the row regardless of `active` (spec rule 7); only *new*
--   assignments are blocked.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_require_active_value()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_template uuid := fn_current_template(NEW.company_id);
  v_model_code text;
  v_color_code text;
  v_size_code  text;
  v_inactive   text;
BEGIN
  IF v_template IS NULL THEN
    RETURN NEW; -- invariant 1 already rejects the row
  END IF;

  SELECT code INTO v_model_code FROM models WHERE id = NEW.model_id;
  SELECT code INTO v_color_code FROM colors WHERE id = NEW.color_id;
  SELECT code INTO v_size_code  FROM sizes  WHERE id = NEW.size_id;

  SELECT v.code INTO v_inactive
    FROM code_template_parts p
    JOIN code_template_values v
      ON v.template_id = p.template_id AND v.part_position = p.position
   WHERE p.template_id = v_template
     AND NOT v.is_active
     AND fn_canonical(v.code, p.charset) = fn_canonical(
           CASE p.kind
             WHEN 'MODEL' THEN btrim(v_model_code)
             WHEN 'COLOR' THEN btrim(v_color_code)
             WHEN 'SIZE'  THEN btrim(v_size_code)
           END, p.charset)
   LIMIT 1;

  IF v_inactive IS NOT NULL THEN
    RAISE EXCEPTION
      'variant uses inactive template value "%"; deactivate-then-insert is forbidden (spec §4.8 rule 7)',
      v_inactive
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_require_active_value
  BEFORE INSERT OR UPDATE OF sku, model_id, color_id, size_id ON "variants"
  FOR EACH ROW EXECUTE FUNCTION fn_require_active_value();

-- =============================================================================
-- INVARIANT 3 — trg_prevent_value_deactivation
--   Deactivating a code_template_value that appears in any variant_code_link is
--   rejected: the printed label would otherwise lose its meaning. A new value
--   is the correct replacement (spec §4.8 rule 3).
--
--   variant_code_links.part_codes records the resolved code per part position at
--   print time, so this check never has to re-parse a variable-length code.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_prevent_value_deactivation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_link_count int;
BEGIN
  IF OLD.is_active AND NOT NEW.is_active THEN
    SELECT count(*) INTO v_link_count
      FROM variant_code_links l
      JOIN code_templates t
        ON t.version = l.template_version AND t.company_id = l.company_id
     WHERE t.id = NEW.template_id
       AND l.part_codes ->> NEW.part_position::text = NEW.code;

    IF v_link_count > 0 THEN
      RAISE EXCEPTION
        'value "%" (part %) is used by % printed code(s) and cannot be deactivated; add a new value instead (spec §4.8 rule 3)',
        NEW.code, NEW.part_position, v_link_count
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_value_deactivation
  BEFORE UPDATE OF is_active ON "code_template_values"
  FOR EACH ROW EXECUTE FUNCTION fn_prevent_value_deactivation();

-- =============================================================================
-- INVARIANT 4 — uq_code_templates_one_current
--   Only one is_current = true template per company.
-- =============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS "uq_code_templates_one_current"
  ON "code_templates" ("company_id")
  WHERE "is_current" AND "deleted_at" IS NULL;

-- =============================================================================
-- INVARIANT 5 — trg_guard_template_spec_update
--   Changing `spec` on a template that is current AND has printed codes is
--   rejected; the only legal path is a new version plus a one-time grant
--   (spec §4.8 rule 5).
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_guard_template_spec_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_link_count int;
BEGIN
  IF NEW.spec IS DISTINCT FROM OLD.spec THEN
    -- Any version with printed codes is frozen, current or not: a label already
    -- on a garment in the shop must keep meaning what it meant (spec rule 6).
    SELECT count(*) INTO v_link_count
      FROM variant_code_links l
     WHERE l.company_id = OLD.company_id
       AND l.template_version = OLD.version;

    IF v_link_count > 0 THEN
      RAISE EXCEPTION
        'template v% has % printed code(s); changing its spec requires a new version and a grant (spec §4.8 rule 5)',
        OLD.version, v_link_count
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_template_spec_update
  BEFORE UPDATE OF spec ON "code_templates"
  FOR EACH ROW EXECUTE FUNCTION fn_guard_template_spec_update();

-- =============================================================================
-- Structural / hygiene checks (not one of the five, but the same class of rule)
-- =============================================================================

-- Money is never negative on a price. Zero is legal (give-away / warranty).
ALTER TABLE "price_list_items"
  ADD CONSTRAINT "price_list_items_price_non_negative"
  CHECK ("price" >= 0);

ALTER TABLE "permission_grants"
  ADD CONSTRAINT "permission_grants_uses_remaining_non_negative"
  CHECK ("uses_remaining" >= 0);

-- Two-digit colour codes and #RRGGBB swatches (spec §4.7).
ALTER TABLE "colors"
  ADD CONSTRAINT "colors_code_two_digits" CHECK ("code" ~ '^[0-9]{2}$');

ALTER TABLE "colors"
  ADD CONSTRAINT "colors_hex_format" CHECK ("hex" ~ '^#[0-9A-Fa-f]{6}$');

-- One MAIN warehouse per company (spec §4.4).
CREATE UNIQUE INDEX IF NOT EXISTS "uq_warehouse_one_main_per_company"
  ON "warehouses" ("company_id")
  WHERE "kind" = 'MAIN' AND "deleted_at" IS NULL;

-- A BRANCH warehouse names its branch; MAIN / ONLINE do not.
ALTER TABLE "warehouses"
  ADD CONSTRAINT "warehouses_branch_scope_kind"
  CHECK (
    ("kind" = 'BRANCH' AND "branch_id" IS NOT NULL)
    OR ("kind" <> 'BRANCH' AND "branch_id" IS NULL)
  );

-- Template parts start at 1 and are unique per template.
ALTER TABLE "code_template_parts"
  ADD CONSTRAINT "code_template_parts_position_positive"
  CHECK ("position" >= 1);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_code_template_part_position"
  ON "code_template_parts" ("template_id", "position");

-- An approved grant must name its approver (spec §4.10).
ALTER TABLE "permission_grants"
  ADD CONSTRAINT "permission_grants_approval_audit"
  CHECK (
    ("status" IN ('APPROVED', 'USED', 'EXPIRED') AND "approved_by" IS NOT NULL)
    OR ("status" IN ('PENDING', 'REJECTED'))
  );

-- Owner-only settings can never be downgraded (spec §4.10).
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

-- Append-only tables (spec §4.10, §5, D-26).
CREATE OR REPLACE FUNCTION fn_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only (spec §4.10 / §5 / D-26)', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_settings_versions_no_update
  BEFORE UPDATE OR DELETE ON "settings_versions"
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

CREATE TRIGGER trg_audit_log_no_update
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

CREATE TRIGGER trg_change_log_no_update
  BEFORE UPDATE OR DELETE ON "change_log"
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

CREATE TRIGGER trg_variant_code_links_append_only
  BEFORE UPDATE OR DELETE ON "variant_code_links"
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

-- Keep updated_at honest even when a client forgets to send it.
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

-- `customers` is created by 0002, so its touch trigger is created there.
