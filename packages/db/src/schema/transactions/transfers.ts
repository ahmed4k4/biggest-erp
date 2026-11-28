import {
  check,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { createdAt, money, transferStateEnum, updatedAt } from "../_columns";
import { sql } from "drizzle-orm";
import { companies, devices, users, warehouses } from "../foundation";
import { variants } from "../catalog";

/**
 * Transfers — stock moving between warehouses.
 *
 * The seven-state machine (DRAFT → APPROVED → PREPARING → IN_TRANSIT →
 * PARTIALLY_RECEIVED → RECEIVED, plus CANCELLED) is enforced by
 * `trg_transfer_state_guard` (invariant 7) and mirrored in
 * `@biggest/core/domain/transfer-state` for the client, so the UI can grey out a
 * button without a round-trip.
 *
 * **Where "in transit" stock lives (D-38).** It lives in *neither* warehouse:
 * `IN_TRANSIT` debits the source and credits nothing. A transfer-receive credits
 * the destination. That is one place, never two — the alternative (a virtual
 * transit warehouse) would double-count the moment either side is adjusted.
 */

export const transfers = pgTable(
  "transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Human reference, e.g. `TR-000042`. */
    reference: varchar("reference", { length: 30 }).notNull(),
    sourceWarehouseId: uuid("source_warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    destinationWarehouseId: uuid("destination_warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    state: transferStateEnum("state").notNull().default("DRAFT"),

    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    receivedBy: uuid("received_by").references(() => users.id, { onDelete: "set null" }),

    approvedAt: timestamp("approved_at", { withTimezone: true }),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),

    note: text("note"),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("transfers_company_ref_uq").on(table.companyId, table.reference),
    uniqueIndex("transfers_client_uuid_uq").on(table.clientUuid),
    index("transfers_source_idx").on(table.sourceWarehouseId, table.state),
    index("transfers_destination_idx").on(table.destinationWarehouseId, table.state),
    index("transfers_company_state_idx").on(table.companyId, table.state, table.createdAt),
    // A transfer cannot loop back to its own source (invariant: a data error, not a
    // business rule, so it is a CHECK rather than a trigger).
    check(
      "transfers_distinct_warehouses",
      sql`"source_warehouse_id" <> "destination_warehouse_id"`,
    ),
    // A cancelled transfer must say why (mirrors the sale-cancellation rule).
    check(
      "transfers_cancel_reason_when_cancelled",
      sql`("state" <> 'CANCELLED') OR ("cancel_reason" IS NOT NULL AND length(btrim("cancel_reason")) >= 5)`,
    ),
  ],
);

export const transferLines = pgTable(
  "transfer_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => transfers.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    qtySent: integer("qty_sent").notNull(),
    qtyReceived: integer("qty_received").notNull().default(0),
    /** Cost carried for the destination valuation, piastres. */
    unitCost: money("unit_cost"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("transfer_lines_transfer_variant_uq").on(table.transferId, table.variantId),
    index("transfer_lines_transfer_idx").on(table.transferId),
    index("transfer_lines_variant_idx").on(table.variantId),
    index("transfer_lines_company_idx").on(table.companyId),
    check("transfer_lines_qty_sent_positive", sql`"qty_sent" > 0`),
    // Invariant 8.
    check(
      "transfer_lines_received_lte_sent",
      sql`"qty_received" >= 0 AND "qty_received" <= "qty_sent"`,
    ),
  ],
);
