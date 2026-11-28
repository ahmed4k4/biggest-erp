/**
 * @biggest/db — data layer placeholder.
 *
 * PHASE NOTE: no database is created or started in this phase. This module
 * exists so that (a) the package boundary is real and (b) the schema naming
 * conventions are agreed before a single migration is written.
 *
 * Planned split:
 *   - Branch (Electron): better-sqlite3 + Drizzle, local, survives offline.
 *   - Cloud: Supabase Postgres, authoritative for cross-branch truth.
 *   - Both share the table/column names declared here.
 */
import type { BranchId, IsoDateTime, MinorUnits, OrderId, ProductId } from "@biggest/core";

/** Tables the branch database will own. */
export const BRANCH_TABLES = [
  "products",
  "variants",
  "stock_levels",
  "orders",
  "order_lines",
  "sync_outbox",
  "sync_cursor",
] as const;

export type BranchTable = (typeof BRANCH_TABLES)[number];

/**
 * Shape of a row in `sync_outbox` — the write-ahead queue every branch keeps
 * so a sale is never lost when the network drops mid-transaction.
 */
export type OutboxRow = {
  id: number;
  entity: BranchTable;
  entityId: string;
  operation: "insert" | "update" | "delete";
  /** Serialised payload, already validated. */
  payload: string;
  createdAt: IsoDateTime;
  attempts: number;
  lastError: string | null;
};

/**
 * Naming + integrity conventions shared by every future migration:
 *   - snake_case columns, plural table names
 *   - `id` is a UUIDv7 string (time-ordered, no coordination needed offline)
 *   - money is `*_minor` INTEGER (piastres) — never NUMERIC/float
 *   - every table has `created_at`/`updated_at` as ISO-8601 TEXT in SQLite
 *   - deletes are soft (`deleted_at`) so sync can replay them
 */
export const CONVENTIONS = {
  idStrategy: "uuidv7",
  moneyType: "integer-minor-units",
  timestamps: "iso-8601-text",
  softDelete: true,
  naming: "snake_case",
} as const;

/** Minimal row types the first migration will create — types only, no runtime. */
export type ProductRow = {
  id: ProductId;
  slug: string;
  name_ar: string;
  name_en: string;
  category: string;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
  deleted_at: IsoDateTime | null;
};

export type StockLevelRow = {
  id: string;
  sku: string;
  branch_id: BranchId;
  on_hand: number;
  reserved: number;
  reorder_point: number;
  updated_at: IsoDateTime;
};

export type OrderRow = {
  id: OrderId;
  reference: string;
  branch_id: BranchId;
  status: string;
  total_minor: MinorUnits;
  created_at: IsoDateTime;
};

/**
 * createBranchDb — placeholder.
 * Will return a Drizzle client bound to the branch's better-sqlite3 handle.
 */
export function createBranchDb(_filePath: string): never {
  throw new Error(
    "@biggest/db: the branch database is not implemented in this phase. See docs/PROGRESS.md.",
  );
}
