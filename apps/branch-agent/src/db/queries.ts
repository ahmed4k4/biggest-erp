import { and, asc, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { LocalDb } from "./migrate";
import {
  models,
  variants,
  colors,
  sizes,
  categories,
  sales,
  saleLines,
  inventoryMovements,
  customers,
  deviceState,
  branches,
} from "./schema";

/**
 * Reads for the POS screen.
 *
 * Every statement below is **parameterised** by Drizzle's builder — there is no
 * string-concatenated SQL anywhere in this file, which is the whole of invariant A
 * in the Phase-8 security review. The one place raw SQL appears (`like`) is a
 * *pattern value*, passed as a bound parameter, never interpolated into the text.
 *
 * Stock is always derived from the ledger (`sum(qty)`), never read from a mutable
 * column, so an offline sale and a later pull cannot disagree (spec §6.3).
 */

export interface CatalogRow {
  variantId: string;
  sku: string;
  barcode: string | null;
  modelId: string;
  modelCode: string;
  nameAr: string;
  nameEn: string;
  salePrice: number;
  categoryId: string | null;
  categoryName: string | null;
  colorName: string;
  colorHex: string;
  sizeName: string;
  imageKey: string | null;
  /** Units available in this branch's warehouse. */
  stock: number;
}

/** Escape a user string for a LIKE pattern so `%` and `_` are literal. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function baseQuery(db: LocalDb, warehouseId: string) {
  // `sum(qty)` is evaluated per variant; the LEFT JOIN keeps a variant with no
  // movement visible (stock 0) instead of hiding it, because a cashier searching
  // for a code needs to be told "zero", not "no such product".
  return db
    .select({
      variantId: variants.id,
      sku: variants.sku,
      barcode: variants.barcodeEan13,
      modelId: models.id,
      modelCode: models.code,
      nameAr: models.nameAr,
      nameEn: models.nameEn,
      salePrice: models.salePrice,
      categoryId: categories.id,
      categoryName: categories.nameEn,
      colorName: colors.nameEn,
      colorHex: colors.hex,
      sizeName: sizes.nameEn,
      imageKey: models.heroImageKey,
      stock: sql<number>`coalesce(sum(${inventoryMovements.qty}), 0)`.mapWith(Number),
    })
    .from(variants)
    .innerJoin(models, eq(models.id, variants.modelId))
    .leftJoin(categories, eq(categories.id, models.categoryId))
    .innerJoin(colors, eq(colors.id, variants.colorId))
    .innerJoin(sizes, eq(sizes.id, variants.sizeId))
    .leftJoin(
      inventoryMovements,
      and(
        eq(inventoryMovements.variantId, variants.id),
        eq(inventoryMovements.warehouseId, warehouseId),
      ),
    )
    .where(
      and(
        eq(variants.isActive, true),
        isNull(variants.deletedAt),
        eq(models.isActive, true),
        isNull(models.deletedAt),
      ),
    )
    .$dynamic();
}

/** The grid: everything sellable in this branch, newest model first. */
export async function listCatalog(
  db: LocalDb,
  warehouseId: string,
  limit = 60,
): Promise<CatalogRow[]> {
  return baseQuery(db, warehouseId)
    .groupBy(variants.id)
    .orderBy(desc(models.code), asc(sizes.sortOrder), asc(colors.sortOrder))
    .limit(limit);
}

/** Search by name, model code or SKU — the cashier typing a partial name. */
export async function searchCatalog(
  db: LocalDb,
  warehouseId: string,
  term: string,
  limit = 30,
): Promise<CatalogRow[]> {
  const trimmed = term.trim();
  if (!trimmed) return listCatalog(db, warehouseId, limit);
  const pattern = likePattern(trimmed);
  return baseQuery(db, warehouseId)
    .where(
      and(
        eq(variants.isActive, true),
        isNull(variants.deletedAt),
        eq(models.isActive, true),
        isNull(models.deletedAt),
        or(
          like(models.nameAr, pattern),
          like(models.nameEn, pattern),
          like(models.code, pattern),
          like(variants.sku, pattern),
        ),
      ),
    )
    .groupBy(variants.id)
    .limit(limit);
}

/**
 * A scan: exact barcode or exact SKU.
 *
 * Exact, not a `LIKE` — a scanner produces the whole code, and a partial match
 * would open the wrong size when two SKUs share a prefix (`…-M` vs `…-M-2`).
 */
export async function findByCode(
  db: LocalDb,
  warehouseId: string,
  code: string,
): Promise<CatalogRow | null> {
  const trimmed = code.trim();
  if (!trimmed) return null;
  const rows = await baseQuery(db, warehouseId)
    .where(
      and(
        eq(variants.isActive, true),
        isNull(variants.deletedAt),
        or(eq(variants.barcodeEan13, trimmed), eq(variants.sku, trimmed)),
      ),
    )
    .groupBy(variants.id)
    .limit(1);
  return rows[0] ?? null;
}

/** Resolve many variant ids at once (checkout revalidates what it is selling). */
export async function findByIds(
  db: LocalDb,
  warehouseId: string,
  ids: string[],
): Promise<CatalogRow[]> {
  if (ids.length === 0) return [];
  return baseQuery(db, warehouseId).where(inArray(variants.id, ids)).groupBy(variants.id);
}

/* ───────────────────────────── customers ────────────────────────────────── */

export interface CustomerRow {
  id: string;
  phone: string;
  fullNameAr: string;
  fullNameEn: string;
}

export async function findCustomerByPhone(db: LocalDb, phone: string): Promise<CustomerRow | null> {
  const rows = await db
    .select({
      id: customers.id,
      phone: customers.phone,
      fullNameAr: customers.fullNameAr,
      fullNameEn: customers.fullNameEn,
    })
    .from(customers)
    .where(and(eq(customers.phone, phone), isNull(customers.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Create a customer locally, flagged for push.
 *
 * The phone is the natural key (spec §4.11), so an existing row is reused rather
 * than duplicated — two cashiers typing the same number must not make two people.
 */
export async function upsertLocalCustomer(
  db: LocalDb,
  companyId: string,
  input: { phone: string; fullNameAr: string; fullNameEn?: string; phoneRaw?: string },
): Promise<CustomerRow> {
  const existing = await findCustomerByPhone(db, input.phone);
  if (existing) return existing;

  const row = {
    id: randomUUID(),
    companyId,
    phone: input.phone,
    phoneRaw: input.phoneRaw ?? input.phone,
    fullNameAr: input.fullNameAr,
    fullNameEn: input.fullNameEn ?? "",
    pendingPush: true,
    updatedAt: new Date().toISOString(),
  };
  await db.insert(customers).values(row);
  return { id: row.id, phone: row.phone, fullNameAr: row.fullNameAr, fullNameEn: row.fullNameEn };
}

/* ───────────────────────────── device / shift ───────────────────────────── */

export interface DeviceIdentity {
  deviceId: string | null;
  companyId: string | null;
  branchId: string;
  branchCode: string;
  warehouseId: string | null;
  deviceLabel: string;
  hasToken: boolean;
}

/** The one row a branch-agent needs before it can sell: who and where it is. */
export async function getDeviceIdentity(db: LocalDb): Promise<DeviceIdentity | null> {
  const state = await db.select().from(deviceState).where(eq(deviceState.id, "self")).limit(1);
  const row = state[0];
  if (!row) return null;

  const branch = await db
    .select({ code: branches.code })
    .from(branches)
    .where(eq(branches.id, row.branchId))
    .limit(1);

  return {
    deviceId: row.deviceId,
    companyId: row.companyId,
    branchId: row.branchId,
    branchCode: branch[0]?.code ?? "???",
    warehouseId: null,
    deviceLabel: row.deviceLabel ?? "TILL",
    hasToken: Boolean(row.deviceToken),
  };
}

/** Today's local takings — the figure the cashier reconciles against the drawer. */
export async function todayTotals(
  db: LocalDb,
  branchId: string,
): Promise<{ count: number; total: number }> {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const rows = await db
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      total: sql<number>`coalesce(sum(${sales.total}), 0)`.mapWith(Number),
    })
    .from(sales)
    .where(
      and(
        eq(sales.branchId, branchId),
        sql`${sales.createdAt} >= ${dayStart.toISOString()}`,
        eq(sales.state, "POSTED"),
      ),
    );
  return rows[0] ?? { count: 0, total: 0 };
}

/** The last few receipts, for the "what did I just sell" panel. */
export async function recentSales(db: LocalDb, branchId: string, limit = 10) {
  const rows = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      total: sales.total,
      paymentMethod: sales.paymentMethod,
      createdAt: sales.createdAt,
      syncedAt: sales.syncedAt,
      lines:
        sql<number>`(select count(*) from ${saleLines} where ${saleLines.saleId} = ${sales.id})`.mapWith(
          Number,
        ),
    })
    .from(sales)
    .where(eq(sales.branchId, branchId))
    .orderBy(desc(sales.createdAt))
    .limit(limit);
  return rows;
}

/** A whole receipt, for the print-preview and the reprint button. */
export async function getSaleReceipt(db: LocalDb, saleId: string) {
  const head = await db.select().from(sales).where(eq(sales.id, saleId)).limit(1);
  if (!head[0]) return null;
  const lines = await db
    .select({
      qty: saleLines.qty,
      unitPrice: saleLines.unitPrice,
      lineTotal: saleLines.lineTotal,
      sku: variants.sku,
      nameAr: models.nameAr,
      nameEn: models.nameEn,
      sizeName: sizes.nameEn,
      colorName: colors.nameEn,
    })
    .from(saleLines)
    .leftJoin(variants, eq(variants.id, saleLines.variantId))
    .leftJoin(models, eq(models.id, variants.modelId))
    .leftJoin(sizes, eq(sizes.id, variants.sizeId))
    .leftJoin(colors, eq(colors.id, variants.colorId))
    .where(eq(saleLines.saleId, saleId));

  return { sale: head[0], lines };
}
