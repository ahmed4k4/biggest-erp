import {
  boolean,
  char,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  createdAt,
  deletedAt,
  money,
  partCharsetEnum,
  partKindEnum,
  updatedAt,
} from "./_columns";
import { companies, permissionGrants, users } from "./foundation";

/**
 * Catalog domain — what the brand sells, and how a label is coded.
 *
 * Table order here follows the dependency graph so the file reads like the
 * schema does: taxonomy → models → variants, with the code-template tables
 * alongside `variants` because `variants.sku` is derived from them.
 */

/* ══════════════════════════════════════════════════════════════════════════
 * categories — the department tree
 * ══════════════════════════════════════════════════════════════════════════ */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Self-reference for a nested tree; null at the root. */
    parentId: uuid("parent_id"),
    slug: varchar("slug", { length: 60 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    // Slugs are unique per company.
    uniqueIndex("categories_company_slug_uq").on(table.companyId, table.slug),
    index("categories_company_idx").on(table.companyId),
    index("categories_parent_idx").on(table.parentId),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * colors — the ten brand colourways (seeded)
 * ══════════════════════════════════════════════════════════════════════════ */
export const colors = pgTable(
  "colors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Two-digit code used in the product code, e.g. `01`. */
    code: char("code", { length: 2 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    /** `#RRGGBB` swatch. */
    hex: char("hex", { length: 7 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("colors_company_code_uq").on(table.companyId, table.code),
    index("colors_company_idx").on(table.companyId),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * sizes — letter sizes and numeric sizes in one ordered table
 * ══════════════════════════════════════════════════════════════════════════ */
export const sizes = pgTable(
  "sizes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** `S`, `M`, `L`, `XL`, `XXL`, `36`…`44`. Up to 4 chars. */
    code: varchar("code", { length: 4 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("sizes_company_code_uq").on(table.companyId, table.code),
    index("sizes_company_sort_idx").on(table.companyId, table.sortOrder),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * models — a product (a style), before colour/size split
 * ══════════════════════════════════════════════════════════════════════════ */
export const models = pgTable(
  "models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Six-character model code used in the product code, e.g. `014200`. */
    code: char("code", { length: 6 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    /** Purchase cost in piastres; null until the first receipt. */
    costPrice: money("cost_price"),
    /** Default sale price in piastres. Per-variant prices override this. */
    salePrice: money("sale_price").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    /** The image shown in listings — a `model_images.id`. FK added in 0002. */
    heroImageId: uuid("hero_image_id"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("models_company_code_uq").on(table.companyId, table.code),
    // "list models by category" is the most common catalogue query.
    index("models_company_category_idx").on(table.companyId, table.categoryId),
    index("models_company_active_idx").on(table.companyId, table.isActive),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * model_images — gallery entries
 * ══════════════════════════════════════════════════════════════════════════ */
export const modelImages = pgTable(
  "model_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    modelId: uuid("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "cascade" }),
    /** Object-storage key, e.g. `models/014200/hero.webp`. */
    r2Key: text("r2_key").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    ordering: integer("ordering").notNull().default(0),
    altAr: text("alt_ar").notNull().default(""),
    altEn: text("alt_en").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    index("model_images_model_idx").on(table.modelId, table.ordering),
    uniqueIndex("model_images_key_uq").on(table.companyId, table.r2Key),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * customers — the retail customer file (spec §4.11)
 *
 * The phone is the natural key. `phone` stores the E.164 form; `phone_raw`
 * keeps exactly what was captured, so the three-format duplicate cases in the
 * seed stay visible instead of being silently normalised away.
 * ══════════════════════════════════════════════════════════════════════════ */
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** E.164, e.g. `+201012345678` — the key the dedupe rule compares. */
    phone: varchar("phone", { length: 20 }).notNull(),
    /** The digits exactly as typed, for audit of the normalisation rule. */
    phoneRaw: varchar("phone_raw", { length: 32 }).notNull(),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull().default(""),
    /** Explicit duplicate marker — set when a differing-format twin is found. */
    duplicateOf: uuid("duplicate_of"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    // Fast lookup by the natural key, scoped to the tenant.
    index("customers_company_phone_idx").on(table.companyId, table.phone),
    index("customers_company_name_idx").on(table.companyId, table.fullNameAr),
    index("customers_duplicate_idx").on(table.duplicateOf),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * variants — the sellable unit: model × colour × size
 * ══════════════════════════════════════════════════════════════════════════ */
export const variants = pgTable(
  "variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    modelId: uuid("model_id")
      .notNull()
      .references(() => models.id, { onDelete: "restrict" }),
    colorId: uuid("color_id")
      .notNull()
      .references(() => colors.id, { onDelete: "restrict" }),
    sizeId: uuid("size_id")
      .notNull()
      .references(() => sizes.id, { onDelete: "restrict" }),
    /**
     * The printed code. Validated against the current template by
     * `trg_validate_variant_sku` — see D-22 for why this is a trigger and not a
     * generated column.
     */
    sku: char("sku", { length: 20 }).notNull(),
    /** Optional EAN-13 for the barcode on the label. */
    barcodeEan13: char("barcode_ean13", { length: 13 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    // One variant per model/colour/size combination.
    uniqueIndex("variants_model_color_size_uq").on(table.modelId, table.colorId, table.sizeId),
    uniqueIndex("variants_sku_uq").on(table.sku),
    index("variants_barcode_idx").on(table.barcodeEan13),
    // "list variants by model" is used by every product screen.
    index("variants_model_idx").on(table.modelId),
    index("variants_company_idx").on(table.companyId),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * code_templates — versioned definitions of the product code
 * ══════════════════════════════════════════════════════════════════════════ */
export const codeTemplates = pgTable(
  "code_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    /** `'-'` or `''` (spec §4.8 rules 1 and 4). */
    separator: char("separator", { length: 1 }).notNull().default("-"),
    /**
     * The full `TemplateSpec` — the same shape `@biggest/core` consumes, so the
     * database and the engine can never disagree about what a template is.
     */
    spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    /** The grant that authorised a *structural* change (spec rule 5). */
    grantId: uuid("grant_id").references(() => permissionGrants.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("code_templates_company_version_uq").on(table.companyId, table.version),
    // Exactly one current template per company — spec §3 invariant 4.
    uniqueIndex("code_templates_one_current_uq")
      .on(table.companyId)
      .where(sql`is_current = true`),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * code_template_parts — the segments of one template version
 * ══════════════════════════════════════════════════════════════════════════ */
export const codeTemplateParts = pgTable(
  "code_template_parts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => codeTemplates.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: partKindEnum("kind").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    /** `A` letters, `N` digits, `AN` both — spec rule 2. */
    charset: partCharsetEnum("charset").notNull(),
    lengthMin: integer("length_min").notNull(),
    lengthMax: integer("length_max").notNull(),
    /** `'0'`, `' '` or `''` (no padding). */
    pad: char("pad", { length: 1 }).notNull().default("0"),
    separatorBefore: char("separator_before", { length: 1 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("code_template_parts_position_uq").on(table.templateId, table.position),
    index("code_template_parts_kind_idx").on(table.templateId, table.kind),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * code_template_values — permitted values per part position
 * ══════════════════════════════════════════════════════════════════════════ */
export const codeTemplateValues = pgTable(
  "code_template_values",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => codeTemplates.id, { onDelete: "cascade" }),
    /** Which part this value belongs to (its `position`). */
    partPosition: integer("part_position").notNull(),
    code: varchar("code", { length: 8 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    /** Only colour-like parts carry a swatch. */
    hex: char("hex", { length: 7 }),
    /**
     * Inactive values stay in the table forever: they are what keeps historical
     * codes parseable (spec rule 7). `trg_require_active_value` blocks *new*
     * variants from using them.
     */
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("code_template_values_uq").on(table.templateId, table.partPosition, table.code),
    index("code_template_values_active_idx").on(
      table.templateId,
      table.partPosition,
      table.isActive,
    ),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * variant_code_links — APPEND-ONLY record of what was printed
 * ══════════════════════════════════════════════════════════════════════════ */
export const variantCodeLinks = pgTable(
  "variant_code_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    /** Which template version produced this code. */
    templateVersion: integer("template_version").notNull(),
    /** The exact string that went on the label. */
    rawCode: text("raw_code").notNull(),
    /**
     * Resolved value code per part position, captured at print time, e.g.
     * `{ "1": "0142", "2": "05", "3": "M" }`. Storing it here means
     * `trg_prevent_value_deactivation` (invariant 3) never has to re-parse a
     * variable-length code, and the audit trail survives a template change.
     */
    partCodes: jsonb("part_codes").$type<Record<string, string>>().notNull().default({}),
    printedAt: timestamp("printed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    index("variant_code_links_variant_idx").on(table.variantId, table.printedAt),
    index("variant_code_links_template_idx").on(table.templateVersion),
    // "has anything been printed from this version?" is asked by the structural
    // guard on every template change, so it gets its own index.
    index("variant_code_links_company_template_idx").on(table.companyId, table.templateVersion),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * price_lists — named price books (retail, wholesale, online)
 * ══════════════════════════════════════════════════════════════════════════ */
export const priceLists = pgTable(
  "price_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    currency: char("currency", { length: 3 }).notNull().default("EGP"),
    /** Exactly one default list per company — partial unique index in 0002. */
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    index("price_lists_company_idx").on(table.companyId),
    uniqueIndex("price_lists_one_default_uq")
      .on(table.companyId)
      .where(sql`is_default = true`),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * price_list_items — the price of one variant in one list
 * ══════════════════════════════════════════════════════════════════════════ */
export const priceListItems = pgTable(
  "price_list_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    priceListId: uuid("price_list_id")
      .notNull()
      .references(() => priceLists.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    /** In piastres. */
    price: money("price").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("price_list_items_uq").on(table.priceListId, table.variantId),
    index("price_list_items_variant_idx").on(table.variantId),
  ],
);
