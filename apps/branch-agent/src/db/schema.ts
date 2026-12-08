import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";

/**
 * The branch's local database (D-79).
 *
 * ## What this is
 *
 * A SQLite file on the cashier's PC holding everything a branch needs to sell with
 * no internet: the catalogue it may sell, its own stock, its customers, its staff,
 * its sales, and the two queues that carry work in and out (`change_log` is the
 * server's feed applied locally; `sync_outbox` is this device's unsent work).
 *
 * ## Shape rules — this is a mirror, not a redesign
 *
 * 1. **Identical ids.** Every table keyed by a `uuid` keeps the server's id, so a
 *    row that syncs twice updates instead of duplicating. Ids are generated
 *    locally in the same v4 form.
 * 2. **Money stays bigint.** Prices are whole *piastres* (`integer` here; the
 *    Postgres column is `bigint`, but a branch cannot hold 2^53 piastres of one
 *    line, and SQLite's INTEGER is 64-bit anyway).
 * 3. **Ephemeral state is flagged, not deleted.** A row the server removed is
 *    marked `deleted_at`, so a sale already on this device still resolves its
 *    lines. The one exception is `change_log_applied`, which is pure bookkeeping.
 * 4. **Timestamps are ISO strings.** SQLite has no date type; storing the exact
 *    `toISOString()` text the API uses avoids a timezone bug at the boundary.
 *
 * Deliberately absent: anything the till cannot act on (transfers in flight,
 * permissions, ETA fields, settings with server-side effects). A branch-agent is
 * not a second copy of the ERP — it is the subset a cashier can use offline.
 */

/* ───────────────────────────── catalogue (read-mostly) ──────────────────── */

export const branches = sqliteTable("branches", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  code: text("code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  cityAr: text("city_ar").notNull().default(""),
  cityEn: text("city_en").notNull().default(""),
  timezone: text("timezone").notNull().default("Africa/Cairo"),
  addressAr: text("address_ar"),
  addressEn: text("address_en"),
  phone: text("phone"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  deletedAt: text("deleted_at"),
  updatedAt: text("updated_at").notNull(),
});

export const warehouses = sqliteTable("warehouses", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  branchId: text("branch_id"),
  kind: text("kind").notNull(),
  code: text("code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  deletedAt: text("deleted_at"),
  updatedAt: text("updated_at").notNull(),
});

export const categories = sqliteTable("categories", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  slug: text("slug").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  deletedAt: text("deleted_at"),
  updatedAt: text("updated_at").notNull(),
});

export const models = sqliteTable("models", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  code: text("code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  categoryId: text("category_id").notNull(),
  /** Piastres. */
  salePrice: integer("sale_price").notNull(),
  descriptionAr: text("description_ar").notNull().default(""),
  descriptionEn: text("description_en").notNull().default(""),
  /** Cached image: a URL (`https://…`) or a local file path. Null = placeholder. */
  heroImageKey: text("hero_image_key"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  deletedAt: text("deleted_at"),
  updatedAt: text("updated_at").notNull(),
});

export const colors = sqliteTable("colors", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  code: text("code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  hex: text("hex").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const sizes = sqliteTable("sizes", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  code: text("code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const variants = sqliteTable(
  "variants",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    modelId: text("model_id").notNull(),
    colorId: text("color_id").notNull(),
    sizeId: text("size_id").notNull(),
    /** The code a scanner reads; the join key for a sale by barcode. */
    sku: text("sku").notNull(),
    barcodeEan13: text("barcode_ean13"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    deletedAt: text("deleted_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("variants_sku_idx").on(t.sku),
    index("variants_barcode_idx").on(t.barcodeEan13),
    index("variants_model_idx").on(t.modelId),
  ],
);

/* ───────────────────────────── people ───────────────────────────────────── */

/**
 * Staff, for the offline PIN login.
 *
 * `pin_hash` is the server's PBKDF2 string and is verified locally with the same
 * algorithm at the same iteration count (D-80). A branch that cannot reach the
 * server still needs to know it is a real cashier, so the hash travels — never
 * the PIN.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  companyId: text("company_id").notNull(),
  phone: text("phone").notNull(),
  fullNameAr: text("full_name_ar").notNull(),
  fullNameEn: text("full_name_en").notNull(),
  pinHash: text("pin_hash").notNull(),
  isOwner: integer("is_owner", { mode: "boolean" }).notNull().default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

export const customers = sqliteTable(
  "customers",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    phone: text("phone").notNull(),
    phoneRaw: text("phone_raw"),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull().default(""),
    notes: text("notes"),
    /** Local-only: set when the row exists only here and has not been pushed. */
    pendingPush: integer("pending_push", { mode: "boolean" }).notNull().default(false),
    deletedAt: text("deleted_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("customers_phone_idx").on(t.phone)],
);

/* ───────────────────────────── stock ────────────────────────────────────── */

/**
 * The ledger. Stock is **movements**, never a mutable number (spec §6.3) — the
 * branch's on-hand is `sum(qty)` for its warehouse, which is why an offline sale
 * and a later pull can never disagree about how many units exist.
 */
export const inventoryMovements = sqliteTable(
  "inventory_movements",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    warehouseId: text("warehouse_id").notNull(),
    variantId: text("variant_id").notNull(),
    qty: integer("qty").notNull(),
    reason: text("reason").notNull(),
    sourceEntity: text("source_entity").notNull(),
    sourceId: text("source_id"),
    note: text("note"),
    deviceId: text("device_id"),
    clientUuid: text("client_uuid").notNull(),
    occurredAt: text("occurred_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("inv_wh_variant_idx").on(t.warehouseId, t.variantId),
    index("inv_source_idx").on(t.sourceEntity, t.sourceId),
  ],
);

/* ───────────────────────────── sales ────────────────────────────────────── */

export const sales = sqliteTable(
  "sales",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    branchId: text("branch_id").notNull(),
    warehouseId: text("warehouse_id").notNull(),
    deviceId: text("device_id"),
    cashierId: text("cashier_id"),
    customerId: text("customer_id"),
    /** `<branch code>-<device label>-<6-digit seq>` (D-78). */
    invoiceNumber: text("invoice_number").notNull(),
    invoiceSeq: integer("invoice_seq").notNull(),
    state: text("state").notNull().default("POSTED"),
    subtotal: integer("subtotal").notNull(),
    saleDiscount: integer("sale_discount").notNull().default(0),
    tax: integer("tax").notNull().default(0),
    total: integer("total").notNull(),
    paid: integer("paid").notNull(),
    changeDue: integer("change_due").notNull().default(0),
    paymentMethod: text("payment_method").notNull().default("CASH"),
    clientUuid: text("client_uuid").notNull(),
    happenedAtDevice: text("happened_at_device").notNull(),
    /** Local-only until the push confirms; NULL once the server owns the row. */
    syncedAt: text("synced_at"),
    /**
     * Egyptian Tax Authority hand-off (D-86). Nothing is sent yet — the stub logs
     * the payload. `NULL` = not attempted, `PENDING` = queued for ETA, `STUBBED` =
     * logged by the stub, `FAILED` = the attempt errored. Local-only: it is not
     * part of the sync payload, so the server's sale never sees it.
     */
    etaStatus: text("eta_status"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("sales_client_uuid_idx").on(t.clientUuid),
    index("sales_created_idx").on(t.createdAt),
  ],
);

export const saleLines = sqliteTable(
  "sale_lines",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id").notNull(),
    saleId: text("sale_id").notNull(),
    variantId: text("variant_id").notNull(),
    qty: integer("qty").notNull(),
    unitPrice: integer("unit_price").notNull(),
    lineDiscount: integer("line_discount").notNull().default(0),
    lineTotal: integer("line_total").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("sale_lines_sale_idx").on(t.saleId)],
);

/* ───────────────────────────── sync ─────────────────────────────────────── */

/**
 * This device's unsent work.
 *
 * `clientId` is the idempotency key the server dedupes on, and `payload` is the
 * exact body `POST /v1/sync/push` expects for that entity — so the sender never
 * has to reconstruct a payload from local tables, which is where an offline and
 * an online sale would otherwise drift apart.
 */
export const syncOutbox = sqliteTable(
  "sync_outbox",
  {
    clientId: text("client_id").primaryKey(),
    companyId: text("company_id").notNull(),
    deviceId: text("device_id").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    op: text("op").notNull().default("INSERT"),
    payload: text("payload").notNull(),
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    lastAttemptAt: text("last_attempt_at"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("outbox_status_idx").on(t.status, t.createdAt)],
);

/**
 * The server's change feed, already applied.
 *
 * Keeping the raw row (not only `seq`) is what makes a pull idempotent and
 * debuggable: if applying seq 140 failed halfway, the row is here to retry, and
 * `seq` is the primary key so re-delivery is an upsert, never a duplicate.
 */
export const changeLog = sqliteTable(
  "change_log",
  {
    seq: integer("seq").primaryKey(),
    companyId: text("company_id").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    op: text("op").notNull(),
    payload: text("payload").notNull(),
    branchScope: text("branch_scope"),
    appliedAt: text("applied_at").notNull(),
  },
  (t) => [index("change_log_entity_idx").on(t.entity, t.entityId)],
);

/** One row: this device's identity and how far it has read. */
export const deviceState = sqliteTable("device_state", {
  id: text("id").primaryKey(), // always 'self'
  deviceId: text("device_id"),
  companyId: text("company_id"),
  branchId: text("branch_id").notNull(),
  /** The device's API token. Written once by pairing; never logged. */
  deviceToken: text("device_token"),
  deviceLabel: text("device_label"),
  lastSeq: integer("last_seq").notNull().default(0),
  lastPullAt: text("last_pull_at"),
  lastPushAt: text("last_push_at"),
  lastError: text("last_error"),
  /**
   * The ETA toggle (D-86, SQLite migration 2). Off by default: a till that has not
   * opted in must not even build the payload. It lives here because the ETA
   * hand-off is the till's own responsibility, not a company-wide server policy yet.
   */
  etaEnabled: integer("eta_enabled", { mode: "boolean" }).notNull().default(false),
});

/**
 * Invoice sequence, per branch per device.
 *
 * The server's `next_invoice_seq` is a Postgres sequence and cannot run offline,
 * so the branch keeps its own counter. It is *scoped to this device*, which is
 * exactly why the invoice number embeds the device label: two devices in one
 * branch never issue the same number even while both are offline (spec §6.3).
 */
export const invoiceSequences = sqliteTable(
  "invoice_sequences",
  {
    branchId: text("branch_id").notNull(),
    deviceId: text("device_id").notNull(),
    nextSeq: integer("next_seq").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.deviceId] })],
);
