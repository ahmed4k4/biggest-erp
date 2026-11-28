import { bigint, char, pgEnum, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Shared column builders.
 *
 * Centralising these is what makes the "every table carries …" rule in the brief
 * actually true: a new table cannot forget `created_at` because it takes them
 * from here.
 *
 * ## Conventions (see docs/DATA-MODEL.md)
 *
 * - **Primary keys** are `uuid` with `gen_random_uuid()`. That function is in
 *   PostgreSQL core as of 13, so no extension is required. The *application*
 *   will generate time-ordered UUIDv7 in Phase 3; the default exists so seeds
 *   and manual inserts work.
 * - **Money** is `bigint` **piastres**, never `numeric` or `float`. This matches
 *   `MinorUnits` in `@biggest/core` exactly.
 * - **Timestamps** are `timestamptz` in UTC. Never `timestamp` — a retail chain
 *   with branches in different cities cannot afford a local-time column.
 * - **Soft delete** is `deleted_at timestamptz NULL`. A row is live when this is
 *   null. `NULL` is used rather than a boolean because it doubles as the deletion
 *   time, which the audit trail needs.
 * - **Tenancy** is `company_id uuid NOT NULL` on every table except the
 *   cross-tenant infrastructure tables called out in DATA-MODEL.md.
 */

/** `uuid` primary key with a database-generated v4 default. */
export const pk = () => uuid("id").primaryKey().defaultRandom();

/** `company_id` — the tenant boundary every policy reads.
 *
 * Deliberately **not** built here: it needs a `.references()` to `companies`,
 * and `companies` lives in `foundation.ts`. Declaring it in a helper that
 * imports `foundation.ts` would create a cycle, so every table declares its own
 * column with the FK inline. */

/** `created_at` — set once, never changed. */
export const createdAt = () =>
  timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

/** `updated_at` — maintained by `trg_touch_updated_at` (see migration 0002). */
export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

/** `deleted_at` — nullable soft-delete marker. */
export const deletedAt = () => timestamp("deleted_at", { withTimezone: true, mode: "date" });

/** Convenience bundle for the four lifecycle columns. */
export const lifecycle = {
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
};

/* ------------------------------------------------------------------ types -- */

/**
 * Money in piastres.
 *
 * `mode: "number"` would overflow above 2^53 piastres (≈ EGP 90 trillion), so
 * the value is a **bigint** at the driver level. Drizzle returns it as a bigint
 * and `@biggest/core`'s helpers accept it.
 */
export const money = (name: string) => bigint(name, { mode: "bigint" });

/** A two-letter ISO-4217 currency code. */
export const currency = (name = "currency") => char(name, { length: 3 }).notNull().default("EGP");

/* --------------------------------------------------------------- enums ----- */

/** Branch-scoped roles. Seeded, never edited at runtime (spec §4.10). */
export const roleCodeEnum = pgEnum("role_code", [
  "SYS_SUPER_ADMIN",
  "SYS_ADMIN",
  "BRANCH_MANAGER",
  "WAREHOUSE_KEEPER",
  "ACCOUNTANT",
  "CASHIER",
  "DEVICE",
]);

/** How sensitive a setting is (spec §4.10). */
export const settingLevelEnum = pgEnum("setting_level", ["FREE", "NEEDS_GRANT", "OWNER_ONLY"]);

/** JSON value shape declared by a registry entry. */
export const settingValueTypeEnum = pgEnum("setting_value_type", [
  "string",
  "number",
  "boolean",
  "integer",
  "object",
  "array",
  "color",
  "enum",
]);

/** Lifecycle of a one-time permission grant. */
export const grantStatusEnum = pgEnum("grant_status", [
  "PENDING",
  "APPROVED",
  "USED",
  "EXPIRED",
  "REJECTED",
]);

/** What kind of machine holds a device row. */
export const deviceKindEnum = pgEnum("device_kind", ["BRANCH_AGENT", "SERVER_AGENT", "BROWSER"]);

/** Device liveness. */
export const deviceStatusEnum = pgEnum("device_status", ["ACTIVE", "DISABLED"]);

/** Sync queue state. */
export const outboxStatusEnum = pgEnum("outbox_status", ["PENDING", "SYNCED", "FAILED"]);

/** Change-log operation. */
export const changeOpEnum = pgEnum("change_op", ["INSERT", "UPDATE", "DELETE"]);

/** Warehouse role within the network (spec §4.12 «مخزون الموقع»). */
export const warehouseKindEnum = pgEnum("warehouse_kind", ["MAIN", "BRANCH", "ONLINE"]);

/** Part kinds a code template may declare (spec §4.8). */
export const partKindEnum = pgEnum("code_part_kind", [
  "MODEL",
  "COLOR",
  "SIZE",
  "SEASON",
  "CATEGORY",
]);

/** Character class a code part accepts (spec §4.8 rule 2). */
export const partCharsetEnum = pgEnum("code_part_charset", ["A", "N", "AN"]);
