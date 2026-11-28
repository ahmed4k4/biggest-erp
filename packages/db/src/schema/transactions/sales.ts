import { index, integer, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { createdAt, money, paymentMethodEnum, saleStateEnum, updatedAt } from "../_columns";
import { branches, companies, devices, users, warehouses } from "../foundation";
import { customers, variants } from "../catalog";

/**
 * Sales — the invoice, its lines, and returns.
 *
 * A sale is never deleted (invariant 2): cancellation is `POSTED → CANCELLED`,
 * and the cancellation trigger posts a compensating `CANCEL_SALE` movement for
 * every line (invariant 3), so the ledger always explains the stock count.
 *
 * `client_uuid` is unique both here and on the ledger (invariant 6): a sync
 * retry from an offline device finds the existing row and is skipped by a
 * BEFORE INSERT trigger that returns NULL — no duplicate, and no error for the
 * client, because a retry is a *success*.
 */

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Stock leaves this warehouse. */
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    cashierId: uuid("cashier_id").references(() => users.id, { onDelete: "set null" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),

    /** Unique per (branch, device, seq) — D-37. */
    invoiceNumber: varchar("invoice_number", { length: 40 }).notNull(),
    /** The device-local sequence that produced `invoice_number`. */
    invoiceSeq: integer("invoice_seq").notNull(),

    state: saleStateEnum("state").notNull().default("POSTED"),

    /** All money in piastres. Invariant 4 defines the arithmetic. */
    subtotal: money("subtotal").notNull(),
    saleDiscount: money("sale_discount").notNull(),
    tax: money("tax").notNull(),
    total: money("total").notNull(),
    paid: money("paid").notNull(),
    changeDue: money("change_due").notNull(),
    paymentMethod: paymentMethodEnum("payment_method").notNull().default("CASH"),

    cancelledReason: text("cancelled_reason"),
    cancelledBy: uuid("cancelled_by").references(() => users.id, { onDelete: "set null" }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),

    /** ETA e-invoice fields, prepared now and unused until Phase 5 (§4.13). */
    etaReceiptId: text("eta_receipt_id"),
    etaStatus: varchar("eta_status", { length: 20 }),
    etaQrContent: text("eta_qr_content"),
    etaSubmittedAt: timestamp("eta_submitted_at", { withTimezone: true }),

    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("sales_client_uuid_uq").on(table.clientUuid),
    uniqueIndex("sales_branch_device_seq_uq").on(table.branchId, table.deviceId, table.invoiceSeq),
    uniqueIndex("sales_invoice_number_uq").on(table.companyId, table.invoiceNumber),
    index("sales_branch_time_idx").on(table.branchId, table.happenedAtServer),
    index("sales_customer_idx").on(table.customerId, table.happenedAtServer),
    index("sales_cashier_idx").on(table.cashierId, table.happenedAtServer),
    index("sales_company_state_idx").on(table.companyId, table.state),
    index("sales_warehouse_idx").on(table.warehouseId),
  ],
);

export const saleLines = pgTable(
  "sale_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    qty: integer("qty").notNull(),
    unitPrice: money("unit_price").notNull(),
    lineDiscount: money("line_discount").notNull(),
    /** `qty * unitPrice - lineDiscount`, stored so a report need not recompute. */
    lineTotal: money("line_total").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("sale_lines_sale_idx").on(table.saleId),
    index("sale_lines_variant_idx").on(table.variantId, table.createdAt),
    index("sale_lines_company_idx").on(table.companyId),
  ],
);

export const returnDocuments = pgTable(
  "return_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** The original sale being returned against. */
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "restrict" }),
    reference: varchar("reference", { length: 40 }).notNull(),
    totalRefund: money("total_refund").notNull(),
    reason: text("reason").notNull(),
    /** Set when this return is the inbound half of an exchange. FK added in 0008. */
    isExchangeOf: uuid("is_exchange_of"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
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
    uniqueIndex("return_documents_company_ref_uq").on(table.companyId, table.reference),
    uniqueIndex("return_documents_client_uuid_uq").on(table.clientUuid),
    index("return_documents_sale_idx").on(table.saleId),
    index("return_documents_branch_time_idx").on(table.branchId, table.happenedAtServer),
    index("return_documents_company_idx").on(table.companyId),
  ],
);

export const returnLines = pgTable(
  "return_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    returnId: uuid("return_id")
      .notNull()
      .references(() => returnDocuments.id, { onDelete: "cascade" }),
    saleLineId: uuid("sale_line_id")
      .notNull()
      .references(() => saleLines.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    qty: integer("qty").notNull(),
    refundAmount: money("refund_amount").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("return_lines_return_idx").on(table.returnId),
    index("return_lines_sale_line_idx").on(table.saleLineId),
    index("return_lines_variant_idx").on(table.variantId),
    index("return_lines_company_idx").on(table.companyId),
  ],
);
