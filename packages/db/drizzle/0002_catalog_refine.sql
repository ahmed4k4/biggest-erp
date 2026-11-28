-- =============================================================================
-- 0002_catalog_refine.sql — column-level refinements that 0000 could not carry
-- because the Phase-2 brief tightened the contract after the initial generate.
--
--   1. Money → bigint piastres (D-24). 0000 emitted integer(n) because the
--      Drizzle column was `.integer()`; the brand-brief invariant is bigint.
--   2. customers — spec §4.11. Absent from the first generate.
--   3. variant_code_links.part_codes — the resolved code per part position,
--      so invariant 3 never has to re-parse a variable-length code.
--   4. branch codes are exactly 3 upper-case alphanumerics.
-- =============================================================================

-- 1. Money as bigint ------------------------------------------------------------------
ALTER TABLE "models"           ALTER COLUMN "cost_price" TYPE bigint USING "cost_price"::bigint;
ALTER TABLE "models"           ALTER COLUMN "sale_price" TYPE bigint USING "sale_price"::bigint;
ALTER TABLE "price_list_items" ALTER COLUMN "price"      TYPE bigint USING "price"::bigint;

-- 2. customers (spec §4.11) -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS "customers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "company_id" uuid NOT NULL,
  "phone" varchar(20) NOT NULL,
  "phone_raw" varchar(32) NOT NULL,
  "full_name_ar" text NOT NULL,
  "full_name_en" text DEFAULT '' NOT NULL,
  "duplicate_of" uuid,
  "notes" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "customers_company_id_companies_id_fk"
    FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE restrict,
  CONSTRAINT "customers_duplicate_of_customers_id_fk"
    FOREIGN KEY ("duplicate_of") REFERENCES "public"."customers"("id") ON DELETE set null
);

CREATE INDEX IF NOT EXISTS "customers_company_phone_idx"
  ON "customers" ("company_id", "phone");
CREATE INDEX IF NOT EXISTS "customers_company_name_idx"
  ON "customers" ("company_id", "full_name_ar");
CREATE INDEX IF NOT EXISTS "customers_duplicate_idx"
  ON "customers" ("duplicate_of");

-- 3. resolved part codes on the printed-code audit trail -------------------------------
ALTER TABLE "variant_code_links"
  ADD COLUMN IF NOT EXISTS "part_codes" jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 4. branch codes are exactly 3 upper-case characters ----------------------------------
ALTER TABLE "branches"
  ADD CONSTRAINT "branches_code_shape" CHECK ("code" ~ '^[A-Z0-9]{3}$');

-- 5. customers keeps updated_at honest (fn_touch_updated_at comes from 0001) -----------
CREATE TRIGGER trg_touch_customers
  BEFORE UPDATE ON "customers"
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();
