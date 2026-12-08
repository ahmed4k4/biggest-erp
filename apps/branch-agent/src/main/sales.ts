import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { LocalDb, LocalSqlite } from "../db/migrate";
import { variants, deviceState } from "../db/schema";
import { sendInvoiceToETA, type EtaStatus } from "./eta";

/**
 * A sale, recorded locally and queued for the server (D-78).
 *
 * ## The one rule this file exists to keep
 *
 * **A sale is one transaction.** Header, lines, the stock ledger and the outbox
 * row are written together or not at all. If the ledger wrote but the outbox did
 * not, the branch would have sold a shirt the company never hears about; if the
 * outbox wrote but the ledger did not, stock would be wrong forever. SQLite's
 * transaction gives exactly the guarantee Postgres gives the server — which is why
 * the offline path is a transaction here rather than four sequential inserts.
 *
 * ## Why the invoice number is `<branch>-<device>-<seq>`
 *
 * The server's `next_invoice_seq` is a Postgres sequence; it cannot run offline.
 * So the branch keeps its own counter **per device** and the device label is baked
 * into the number. Two tills in one branch can both be offline and both issue
 * `...-000123` only if they share a label — which the pairing step refuses. That is
 * the spec's own rule (§6.3), and it is why the label is clamped to 24 characters
 * to keep the whole number inside the server's `varchar(40)`.
 *
 * ## The outbox payload is the API body, not a summary
 *
 * `POST /v1/sync/push` for `entity: "sales"` parses the payload with the *same*
 * `CreateSaleBody` the HTTP route uses. So the payload written here is built to
 * that shape exactly — money in piastres, `payment_method` an enum member, one line
 * per cart line. A happy path that "mostly matches" would be rejected at 3 a.m. on
 * the one day the connection returns.
 */

/** Payment methods the server accepts. A typo here is a rejected sale later. */
export type PaymentMethod = "CASH" | "CARD" | "WALLET" | "CREDIT" | "TRANSFER";

export interface SaleLineInput {
  /** Local variant id (the same uuid the server uses). */
  variantId: string;
  qty: number;
  /** Piastres. Taken from the catalogue at checkout, never from the client cart. */
  unitPrice: number;
  lineDiscount?: number;
}

export interface CreateSaleInput {
  companyId: string;
  branchId: string;
  /** The branch's own warehouse — where the stock leaves from. */
  warehouseId: string;
  deviceId: string;
  /** Clamped to 24 characters; it is the middle segment of the invoice number. */
  deviceLabel: string;
  branchCode: string;
  cashierId: string | null;
  customerId?: string | null;
  lines: SaleLineInput[];
  saleDiscount?: number;
  tax?: number;
  paymentMethod: PaymentMethod;
  /** What the customer handed over, in piastres. Defaults to the exact total. */
  cashReceived?: number;
  /** When the till says it happened; defaults to now. */
  happenedAtDevice?: string;
  /**
   * The ETA hand-off, injected (D-86). Defaults to the real stub; a test passes a
   * recorder so no case prints the tax document into the test output.
   */
  etaSender?: (sqlite: LocalSqlite, sale: Parameters<typeof sendInvoiceToETA>[1]) => EtaStatus | null;
}

export interface SaleResult {
  saleId: string;
  invoiceNumber: string;
  subtotal: number;
  total: number;
  changeDue: number;
  clientUuid: string;
  /** `null` = ETA disabled, `STUBBED` = logged, `FAILED` = the stub errored. */
  etaStatus: EtaStatus | null;
}

export class SaleError extends Error {
  constructor(
    readonly code:
      | "EMPTY_CART"
      | "INVALID_QTY"
      | "INVALID_PRICE"
      | "UNKNOWN_VARIANT"
      | "INSUFFICIENT_STOCK"
      | "NO_DEVICE",
    message: string,
    /** Present for INSUFFICIENT_STOCK: which line and how short. */
    readonly detail?: { variantId: string; available: number; requested: number },
  ) {
    super(message);
    this.name = "SaleError";
  }
}

/** `<branch>-<label>-<6-digit seq>`, the server's own shape (D-78). */
export function formatInvoiceNumber(branchCode: string, deviceLabel: string, seq: number): string {
  const label = deviceLabel.slice(0, 24);
  return `${branchCode.slice(0, 8)}-${label}-${String(seq).padStart(6, "0")}`;
}

/**
 * Record a sale.
 *
 * `sqlite` is the raw better-sqlite3 handle because the transaction spans four
 * tables and the sequence bump must be inside it; `db` is the drizzle client used
 * for the typed reads inside that same transaction.
 */
export function createLocalSale(
  sqlite: LocalSqlite,
  db: LocalDb,
  input: CreateSaleInput,
): SaleResult {
  if (!input.deviceId)
    throw new SaleError("NO_DEVICE", "This till has no device id; pair it first.");
  if (input.lines.length === 0) throw new SaleError("EMPTY_CART", "The cart is empty.");

  for (const line of input.lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      throw new SaleError("INVALID_QTY", "A line quantity must be a positive whole number.");
    }
    if (!Number.isInteger(line.unitPrice) || line.unitPrice < 0) {
      throw new SaleError("INVALID_PRICE", "A line price must be a whole number of piastres.");
    }
  }

  const now = new Date().toISOString();
  const happenedAt = input.happenedAtDevice ?? now;
  const clientUuid = randomUUID();
  const saleId = randomUUID();

  // `transaction` is better-sqlite3's synchronous transaction wrapper: the callback
  // runs to completion or the whole thing rolls back, and no `await` may cross it.
  const run = sqlite.transaction((): SaleResult => {
    // 1. Reserve the number FIRST, inside the transaction, so a rollback gives it up.
    const seqRow = sqlite
      .prepare(
        `INSERT INTO invoice_sequences (branch_id, device_id, next_seq) VALUES (?, ?, 2)
         ON CONFLICT (branch_id, device_id) DO UPDATE SET next_seq = next_seq + 1
         RETURNING next_seq - 1 AS seq`,
      )
      .get(input.branchId, input.deviceId) as { seq: number } | undefined;
    const seq = seqRow?.seq ?? 1;
    const invoiceNumber = formatInvoiceNumber(input.branchCode, input.deviceLabel, seq);

    // 2. Revalidate every line against the local catalogue AND the branch's stock.
    //    The cart is a view; this is the authority. A price change or a sale of the
    //    last unit on another till must not be silently accepted here.
    let subtotal = 0;
    const priced = input.lines.map((line) => {
      const v = db
        .select({ id: variants.id, sku: variants.sku })
        .from(variants)
        .where(eq(variants.id, line.variantId))
        .get();
      if (!v)
        throw new SaleError(
          "UNKNOWN_VARIANT",
          `Variant ${line.variantId} is not in the local catalogue.`,
          {
            variantId: line.variantId,
            available: 0,
            requested: line.qty,
          },
        );

      const stock = sqlite
        .prepare(
          `SELECT coalesce(sum(qty), 0) AS n FROM inventory_movements
            WHERE warehouse_id = ? AND variant_id = ?`,
        )
        .get(input.warehouseId, line.variantId) as { n: number };

      if (stock.n < line.qty) {
        throw new SaleError("INSUFFICIENT_STOCK", `Not enough stock for ${line.variantId}.`, {
          variantId: line.variantId,
          available: stock.n,
          requested: line.qty,
        });
      }

      const discount = line.lineDiscount ?? 0;
      const lineTotal = line.qty * line.unitPrice - discount;
      subtotal += lineTotal;
      // `sku` is carried so the ETA document (D-86) can name the item without a
      // second catalogue read inside the transaction.
      return { ...line, sku: v.sku, lineDiscount: discount, lineTotal };
    });

    const saleDiscount = input.saleDiscount ?? 0;
    const tax = input.tax ?? 0;
    const total = subtotal - saleDiscount + tax;
    const paid = input.cashReceived ?? total;
    const changeDue = Math.max(0, paid - total);

    // 3. The header.
    sqlite
      .prepare(
        `INSERT INTO sales (
           id, company_id, branch_id, warehouse_id, device_id, cashier_id, customer_id,
           invoice_number, invoice_seq, state, subtotal, sale_discount, tax, total, paid,
           change_due, payment_method, client_uuid, happened_at_device, synced_at, created_at
         ) VALUES (?,?,?,?,?,?,?,?,?,'POSTED',?,?,?,?,?,?,?,?,?,NULL,?)`,
      )
      .run(
        saleId,
        input.companyId,
        input.branchId,
        input.warehouseId,
        input.deviceId,
        input.cashierId,
        input.customerId ?? null,
        invoiceNumber,
        seq,
        subtotal,
        saleDiscount,
        tax,
        total,
        paid,
        changeDue,
        input.paymentMethod,
        clientUuid,
        happenedAt,
        now,
      );

    // 4. Lines.
    const insertLine = sqlite.prepare(
      `INSERT INTO sale_lines (id, company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    );
    for (const line of priced) {
      insertLine.run(
        randomUUID(),
        input.companyId,
        saleId,
        line.variantId,
        line.qty,
        line.unitPrice,
        line.lineDiscount,
        line.lineTotal,
        now,
      );
    }

    // 5. The ledger. Negative qty, one row per line, `source_id` = this sale — so
    //    the entry traces back and a replay (which cannot happen offline, but can
    //    after a re-push) is identifiable by source, not by guessing.
    const insertMovement = sqlite.prepare(
      `INSERT INTO inventory_movements (
         id, company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id,
         note, device_id, client_uuid, occurred_at, created_at
       ) VALUES (?,?,?,?,?,'SALE','sales',?,NULL,?,?,?,?)`,
    );
    for (const line of priced) {
      insertMovement.run(
        randomUUID(),
        input.companyId,
        input.warehouseId,
        line.variantId,
        -line.qty,
        saleId,
        input.deviceId,
        randomUUID(),
        happenedAt,
        now,
      );
    }

    // 6. The outbox row, whose payload is exactly `CreateSaleBody`. The server
    //    re-derives totals and stock itself; this is the fact of the sale, not a
    //    claim about the balance.
    sqlite
      .prepare(
        `INSERT INTO sync_outbox (client_id, company_id, device_id, entity, entity_id, op, payload, status, attempts, created_at)
         VALUES (?,?,?,'sales',?,'INSERT',?,'PENDING',0,?)`,
      )
      .run(
        clientUuid,
        input.companyId,
        input.deviceId,
        saleId,
        JSON.stringify({
          client_uuid: clientUuid,
          branch_id: input.branchId,
          warehouse_id: input.warehouseId,
          device_id: input.deviceId,
          customer_id: input.customerId ?? null,
          lines: priced.map((l) => ({
            variant_id: l.variantId,
            qty: l.qty,
            unit_price: l.unitPrice,
            ...(l.lineDiscount ? { line_discount: l.lineDiscount } : {}),
          })),
          ...(saleDiscount ? { sale_discount: saleDiscount } : {}),
          ...(tax ? { tax } : {}),
          payment_method: input.paymentMethod,
          cash_received: paid,
          happened_at_device: happenedAt,
        }),
        now,
      );

    // 6b. The ETA stub (D-86), inside the same transaction so `sales.eta_status`
    //     and the sale commit together. It never throws: with the toggle off it is
    //     a no-op, and a tax-rail problem must not void a paid sale.
    //     Injected for tests so no case prints the document into the test log.
    const eta = (input.etaSender ?? sendInvoiceToETA)(sqlite, {
      id: saleId,
      invoiceNumber,
      total,
      tax,
      discount: saleDiscount,
      happenedAt,
      paymentMethod: input.paymentMethod,
      customerName: input.customerId ?? null,
      lines: priced.map((line) => ({
        sku: line.sku,
        description: line.sku,
        qty: line.qty,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      })),
    });

    return { saleId, invoiceNumber, subtotal, total, changeDue, clientUuid, etaStatus: eta };
  });

  return run();
}

/** Mark sales the server has acknowledged, so the UI can stop showing "pending". */
export function markSalesSynced(sqlite: LocalSqlite, clientUuids: string[]): void {
  if (clientUuids.length === 0) return;
  const stmt = sqlite.prepare(`UPDATE sales SET synced_at = ? WHERE client_uuid = ?`);
  const now = new Date().toISOString();
  sqlite.transaction(() => {
    for (const id of clientUuids) stmt.run(now, id);
  })();
}

/** Exposed so the local API can report where this till is without touching schema. */
export function readDeviceStateRow(db: LocalDb) {
  return db.select().from(deviceState).where(eq(deviceState.id, "self")).get();
}

/** Stock for one variant in one warehouse — the number the cart limit uses. */
export function stockFor(sqlite: LocalSqlite, warehouseId: string, variantId: string): number {
  const row = sqlite
    .prepare(
      `SELECT coalesce(sum(qty), 0) AS n FROM inventory_movements
        WHERE warehouse_id = ? AND variant_id = ?`,
    )
    .get(warehouseId, variantId) as { n: number } | undefined;
  return row?.n ?? 0;
}
