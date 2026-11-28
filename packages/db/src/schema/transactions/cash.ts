import { boolean, index, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  cashMovementKindEnum,
  createdAt,
  expenseCategoryEnum,
  money,
  updatedAt,
} from "../_columns";
import { branches, companies, devices, users } from "../foundation";
import { sales } from "./sales";

/**
 * Cash — the drawer, its sessions, and the money that moves through it.
 *
 * Invariant 14 makes a shift close arithmetic rather than an opinion:
 *
 *   closing = opening + Σ CASH_SALE − Σ RETURN_CASH − Σ EXPENSE
 *             + Σ DEPOSIT − Σ WITHDRAWAL
 *
 * with zero tolerance. `close_cashbox_session()` computes it from the movement
 * rows and refuses a close whose claimed count disagrees, so a till cannot be
 * closed "approximately right".
 */

export const cashboxes = pgTable(
  "cashboxes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("cashboxes_branch_name_uq").on(table.branchId, table.name),
    index("cashboxes_company_idx").on(table.companyId),
  ],
);

export const cashboxSessions = pgTable(
  "cashbox_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    cashboxId: uuid("cashbox_id")
      .notNull()
      .references(() => cashboxes.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    openedBy: uuid("opened_by").references(() => users.id, { onDelete: "set null" }),
    closedBy: uuid("closed_by").references(() => users.id, { onDelete: "set null" }),
    openingBalance: money("opening_balance").notNull(),
    /** Filled by close_cashbox_session(); null while open. */
    expectedClosing: money("expected_closing"),
    countedClosing: money("counted_closing"),
    difference: money("difference"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    clientUuid: uuid("client_uuid").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("cashbox_sessions_client_uuid_uq").on(table.clientUuid),
    // At most one open session per cashbox.
    uniqueIndex("cashbox_sessions_one_open_uq")
      .on(table.cashboxId)
      .where(sql`"closed_at" IS NULL`),
    index("cashbox_sessions_cashbox_idx").on(table.cashboxId, table.openedAt),
    index("cashbox_sessions_branch_time_idx").on(table.branchId, table.openedAt),
    index("cashbox_sessions_company_idx").on(table.companyId),
  ],
);

export const cashMovements = pgTable(
  "cash_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => cashboxSessions.id, { onDelete: "restrict" }),
    kind: cashMovementKindEnum("kind").notNull(),
    /** Always positive; `kind` gives the sign. */
    amount: money("amount").notNull(),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "restrict" }),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("cash_movements_client_uuid_uq").on(table.clientUuid),
    index("cash_movements_session_kind_idx").on(table.sessionId, table.kind),
    index("cash_movements_sale_idx").on(table.saleId),
    index("cash_movements_company_idx").on(table.companyId),
  ],
);

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => cashboxSessions.id, { onDelete: "restrict" }),
    category: expenseCategoryEnum("category").notNull(),
    amount: money("amount").notNull(),
    note: text("note").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    clientUuid: uuid("client_uuid").notNull(),
    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("expenses_client_uuid_uq").on(table.clientUuid),
    index("expenses_session_idx").on(table.sessionId),
    index("expenses_company_category_idx").on(table.companyId, table.category, table.createdAt),
  ],
);
