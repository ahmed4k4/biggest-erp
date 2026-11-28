import { index, integer, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { createdAt, deletedAt, inventoryMovementReasonEnum, money, updatedAt } from "../_columns";
import { companies, devices, users, warehouses } from "../foundation";
import { variants } from "../catalog";

/**
 * Inventory domain â€” the stock ledger.
 *
 * `inventory_movements` is the **single source of truth for stock**. There is no
 * `stock_levels` table: on-hand is `SUM(qty)` over the ledger filtered by
 * `(variant, warehouse)`, and a materialised view is a later optimisation if a
 * report needs it. One writable truth means "negative stock" is a property of the
 * ledger, not a cache that can drift from it.
 *
 * The ledger is APPEND ONLY (invariant 1). A mistake is corrected by posting the
 * compensating movement, never by editing history â€” the same rule the spec applies
 * to attendance and to printed codes.
 */

/* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ
 * inventory_movements â€” APPEND ONLY
 * â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    /** Signed: +receipt, âˆ’sale, +transfer-in, âˆ’transfer-out. Never zero. */
    qty: integer("qty").notNull(),
    reason: inventoryMovementReasonEnum("reason").notNull(),
    /** What produced this movement, e.g. `sales` â€” a table name, checked in SQL. */
    sourceEntity: text("source_entity").notNull(),
    /** The id of the document (sale, transfer, receiptâ€¦) that caused it. */
    sourceId: uuid("source_id"),
    /** Unit cost in piastres at the moment of the movement (moving average). */
    unitCost: money("unit_cost"),
    /** Free-form detail for an ADJUSTMENT / COUNT movement. */
    note: text("note"),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    clientUuid: uuid("client_uuid").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    // The one query every stock screen runs: on-hand for a variant in a warehouse.
    index("inv_mov_variant_warehouse_idx").on(table.variantId, table.warehouseId, table.occurredAt),
    index("inv_mov_warehouse_idx").on(table.warehouseId, table.occurredAt),
    index("inv_mov_source_idx").on(table.sourceEntity, table.sourceId),
    index("inv_mov_company_idx").on(table.companyId),
    // A retried sync push must not double-post.
    uniqueIndex("inv_mov_client_uuid_uq").on(table.clientUuid),
  ],
);

/* â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ
 * stock_receipts â€” goods arriving from a supplier
 * â•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گâ•گ */
export const stockReceipts = pgTable(
  "stock_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    /** Human reference, unique per company, e.g. `SR-000123`. */
    reference: varchar("reference", { length: 30 }).notNull(),
    supplierName: text("supplier_name").notNull(),
    /** Total value received, piastres. */
    totalCost: money("total_cost").notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("stock_receipts_company_ref_uq").on(table.companyId, table.reference),
    uniqueIndex("stock_receipts_client_uuid_uq").on(table.clientUuid),
    index("stock_receipts_warehouse_idx").on(table.warehouseId, table.happenedAtServer),
    index("stock_receipts_company_idx").on(table.companyId),
  ],
);

export const stockReceiptLines = pgTable(
  "stock_receipt_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => stockReceipts.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    qty: integer("qty").notNull(),
    unitCost: money("unit_cost").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("stock_receipt_lines_receipt_idx").on(table.receiptId),
    index("stock_receipt_lines_variant_idx").on(table.variantId),
    index("stock_receipt_lines_company_idx").on(table.companyId),
  ],
);

