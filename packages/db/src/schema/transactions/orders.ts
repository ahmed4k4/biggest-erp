import { index, integer, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { createdAt, money, onlineOrderStateEnum, updatedAt } from "../_columns";
import { branches, companies, warehouses } from "../foundation";
import { customers, variants } from "../catalog";

/**
 * Online orders — spec §4.12 «مخزون الموقع».
 *
 * Stock is **reserved atomically when the order is created** and released on
 * cancellation or timeout (§4.12: «الحجز يتم عند إنشاء الطلب بعملية ذرية في الخادم،
 * ويُفرج عند الإلغاء أو بعد مهلة»). A reservation is not an inventory movement —
 * it is a claim that reduces *available* without changing *on-hand* — but it is
 * still append-only in spirit: a release is a new negative row that points at the
 * reservation it undoes (invariant 13).
 */

export const onlineOrders = pgTable(
  "online_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** The branch that will fulfil it; null for pure online stock. */
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "set null" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    orderNumber: varchar("order_number", { length: 30 }).notNull(),
    state: onlineOrderStateEnum("state").notNull().default("PENDING"),
    subtotal: money("subtotal").notNull(),
    shipping: money("shipping").notNull(),
    total: money("total").notNull(),
    shipToName: text("ship_to_name"),
    shipToPhone: varchar("ship_to_phone", { length: 20 }),
    shipToAddress: text("ship_to_address"),
    note: text("note"),
    cancelledReason: text("cancelled_reason"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("online_orders_number_uq").on(table.companyId, table.orderNumber),
    uniqueIndex("online_orders_client_uuid_uq").on(table.clientUuid),
    index("online_orders_customer_idx").on(table.customerId, table.createdAt),
    index("online_orders_state_idx").on(table.companyId, table.state, table.createdAt),
    index("online_orders_branch_idx").on(table.branchId),
  ],
);

export const onlineOrderLines = pgTable(
  "online_order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => onlineOrders.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    qty: integer("qty").notNull(),
    unitPrice: money("unit_price").notNull(),
    lineTotal: money("line_total").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("online_order_lines_order_idx").on(table.orderId),
    index("online_order_lines_variant_idx").on(table.variantId),
    index("online_order_lines_company_idx").on(table.companyId),
  ],
);

/**
 * Reservations — signed rows against a warehouse's availability.
 * Positive reserves, negative releases. Invariant 13 checks availability under
 * a row lock at insert time.
 */
export const onlineOrderReservations = pgTable(
  "online_order_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => onlineOrders.id, { onDelete: "restrict" }),
    orderLineId: uuid("order_line_id")
      .notNull()
      .references(() => onlineOrderLines.id, { onDelete: "restrict" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "restrict" }),
    /** Positive reserves; negative releases. Never zero. */
    reservedQty: integer("reserved_qty").notNull(),
    /**
     * A release points at the reservation it undoes. A reserve leaves it null.
     * (Invariant 13 / CHECK `reservation_release_shape` in 0009.)
     */
    reservationOf: uuid("reservation_of"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    index("oor_order_idx").on(table.orderId),
    index("oor_variant_warehouse_idx").on(table.variantId, table.warehouseId, table.createdAt),
    index("oor_reservation_of_idx").on(table.reservationOf),
    index("oor_company_idx").on(table.companyId),
    index("oor_warehouse_idx").on(table.warehouseId),
  ],
);
