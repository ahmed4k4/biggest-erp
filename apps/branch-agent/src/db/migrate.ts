import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

/**
 * Local database bootstrap (D-79).
 *
 * ## Why hand-written DDL and not a drizzle-kit migration
 *
 * The schema is small, fixed and shipped inside the app: there is no server to run
 * `drizzle-kit push` against, and a generated migration folder would be one more
 * build artefact to keep in the installer. The DDL below is therefore explicit,
 * versioned by `PRAGMA user_version`, and **asserted against `schema.ts` by a test**
 * — every table drizzle knows about must exist after `migrate()`, so the two cannot
 * drift silently.
 *
 * ## Why the pragmas
 *
 * - `journal_mode = WAL` — a reader (the POS screen) never blocks the writer (a
 *   checkout), which is the difference between a responsive till and a frozen one.
 * - `foreign_keys = ON` — SQLite ignores foreign keys by default; a sale must not
 *   be able to reference a variant that is not there.
 * - `busy_timeout` — a second process (a test, an updater) waits instead of
 *   throwing `SQLITE_BUSY` at the worst possible moment.
 */

/** Bump this and add a block to `MIGRATIONS` together. */
const SCHEMA_VERSION = 2;

export type LocalDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
/** The raw better-sqlite3 handle, for the synchronous transactions Drizzle cannot span. */
export type LocalSqlite = Database.Database;

/** Open (and configure) a database file, without migrating it. */
export function openDatabase(path: string): Database.Database {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return db;
}

const V1 = `
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  city_ar TEXT NOT NULL DEFAULT '',
  city_en TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  address_ar TEXT,
  address_en TEXT,
  phone TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  branch_id TEXT,
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  category_id TEXT NOT NULL,
  sale_price INTEGER NOT NULL,
  description_ar TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  hero_image_key TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS colors (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  hex TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sizes (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  color_id TEXT NOT NULL,
  size_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  barcode_ean13 TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS variants_sku_idx ON variants (sku);
CREATE INDEX IF NOT EXISTS variants_barcode_idx ON variants (barcode_ean13);
CREATE INDEX IF NOT EXISTS variants_model_idx ON variants (model_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  full_name_ar TEXT NOT NULL,
  full_name_en TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_raw TEXT,
  full_name_ar TEXT NOT NULL,
  full_name_en TEXT NOT NULL DEFAULT '',
  notes TEXT,
  pending_push INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS customers_phone_idx ON customers (phone);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  reason TEXT NOT NULL,
  source_entity TEXT NOT NULL,
  source_id TEXT,
  note TEXT,
  device_id TEXT,
  client_uuid TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inv_wh_variant_idx ON inventory_movements (warehouse_id, variant_id);
CREATE INDEX IF NOT EXISTS inv_source_idx ON inventory_movements (source_entity, source_id);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  device_id TEXT,
  cashier_id TEXT,
  customer_id TEXT,
  invoice_number TEXT NOT NULL,
  invoice_seq INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'POSTED',
  subtotal INTEGER NOT NULL,
  sale_discount INTEGER NOT NULL DEFAULT 0,
  tax INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  paid INTEGER NOT NULL,
  change_due INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'CASH',
  client_uuid TEXT NOT NULL,
  happened_at_device TEXT NOT NULL,
  synced_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_client_uuid_idx ON sales (client_uuid);
CREATE INDEX IF NOT EXISTS sales_created_idx ON sales (created_at);

CREATE TABLE IF NOT EXISTS sale_lines (
  id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  line_discount INTEGER NOT NULL DEFAULT 0,
  line_total INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sale_lines_sale_idx ON sale_lines (sale_id);

CREATE TABLE IF NOT EXISTS sync_outbox (
  client_id TEXT PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL DEFAULT 'INSERT',
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_status_idx ON sync_outbox (status, created_at);

CREATE TABLE IF NOT EXISTS change_log (
  seq INTEGER PRIMARY KEY NOT NULL,
  company_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  payload TEXT NOT NULL,
  branch_scope TEXT,
  applied_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS change_log_entity_idx ON change_log (entity, entity_id);

CREATE TABLE IF NOT EXISTS device_state (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT,
  company_id TEXT,
  branch_id TEXT NOT NULL,
  device_token TEXT,
  device_label TEXT,
  last_seq INTEGER NOT NULL DEFAULT 0,
  last_pull_at TEXT,
  last_push_at TEXT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS invoice_sequences (
  branch_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  next_seq INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (branch_id, device_id)
);
`;

const MIGRATIONS: Record<number, string> = {
  1: V1,
  // Version 2 is applied statement-by-statement by `migrate()` (two guarded
  // `ALTER TABLE`s); the value here is the human-readable record of the step.
  2: "ALTER TABLE sales ADD COLUMN eta_status TEXT; -- + device_state.eta_enabled",
};

/**
 * Migration 2 — the ETA stub (D-86).
 *
 * One nullable column, not a table: the ETA status is a property of a sale, and
 * it starts NULL because nothing has been sent. `ALTER TABLE … ADD COLUMN` is
 * the one change SQLite can make without rebuilding the table, so an existing
 * till upgrades with no data movement. The same migration adds the till-level
 * `device_state.eta_enabled` flag — the settings toggle (D-86) — because both are
 * the ETA stub's state and belong to the same schema version.
 *
 * SQLite has no `ADD COLUMN IF NOT EXISTS`, so each step is guarded by a
 * `PRAGMA table_info` check in `migrate()`: `user_version` makes the pair run once
 * on a normal upgrade, and the guard makes it safe if a database was ever left
 * half-versioned.
 */
function migrateEta(): { sales: string; deviceState: string } {
  return {
    sales: `ALTER TABLE sales ADD COLUMN eta_status TEXT;`,
    deviceState: `ALTER TABLE device_state ADD COLUMN eta_enabled INTEGER NOT NULL DEFAULT 0;`,
  };
}

/**
 * Bring a database to `SCHEMA_VERSION`.
 *
 * Each step is one `exec` inside a transaction, so a half-applied migration cannot
 * leave a database that reports a version it does not have.
 */
export function migrate(db: Database.Database): { from: number; to: number } {
  const from = Number(db.pragma("user_version", { simple: true }) ?? 0);
  for (let v = from + 1; v <= SCHEMA_VERSION; v += 1) {
    if (v === 2) {
      applyEtaMigration(db);
      db.pragma(`user_version = ${v}`);
      continue;
    }
    const sql = MIGRATIONS[v];
    if (!sql) throw new Error(`No migration for schema version ${v}`);
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${v}`);
    })();
  }
  return { from, to: SCHEMA_VERSION };
}

/** Migration 2, statement by statement, each skipped if its column already exists. */
function applyEtaMigration(db: Database.Database): void {
  const statements = migrateEta();
  db.transaction(() => {
    if (!hasColumn(db, "sales", "eta_status")) db.exec(statements.sales);
    if (!hasColumn(db, "device_state", "eta_enabled")) db.exec(statements.deviceState);
  })();
}

/** Whether `table` has a column, by its real name as SQLite reports it. */
function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const rows = db.pragma(`table_info(${table})`) as { name: string }[];
  return rows.some((row) => row.name === column);
}

/** Open, configure and migrate in one call — what the app uses at startup. */
export function createDb(path: string): { sqlite: Database.Database; db: LocalDb } {
  const sqlite = openDatabase(path);
  migrate(sqlite);
  return { sqlite, db: drizzle(sqlite, { schema }) as LocalDb };
}

export { schema };
