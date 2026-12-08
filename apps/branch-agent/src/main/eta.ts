/**
 * The Egyptian Tax Authority hand-off — **a stub, by design** (D-86).
 *
 * ## What this is not
 *
 * It does not send anything. There is no network call, no token, no certificate
 * and no endpoint in this file, because the real ETA integration needs a client
 * id/secret issued per company, a signing certificate, and an approval round on
 * the sandbox. Wiring half of that in Phase 10 would be worse than none of it: a
 * "success" that never reached the authority is a tax filing a shop believes it
 * filed.
 *
 * ## What it does
 *
 * It builds the invoice document the ETA will receive — the same fields, in the
 * same shape — and logs it. Doing that now means the mapping is reviewed while
 * it is cheap to change, and Phase 11 replaces one function body (`deliver`)
 * instead of discovering the mapping is wrong at submission time.
 *
 * ## Why the toggle is checked here and not in the caller
 *
 * The caller is the sale path; a sale must never fail because of the tax rail.
 * `sendInvoiceToETA` therefore answers with a status for every input and throws
 * for none, and a till with the toggle off does no work at all — it does not even
 * build the payload.
 */
import type { LocalSqlite } from "../db/migrate";

/** How the stub records the attempt. `NULL` in the column means "not attempted". */
export type EtaStatus = "PENDING" | "STUBBED" | "FAILED";

/** The sale as the local database has it, before mapping. */
export interface SaleForEta {
  id: string;
  invoiceNumber: string;
  total: number;
  tax: number;
  discount: number;
  happenedAt: string;
  paymentMethod: string;
  customerName?: string | null;
  lines: {
    sku: string;
    description: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
  }[];
}

/** One document line, in the currency unit the ETA uses (pounds, not piastres). */
export interface EtaLine {
  internalCode: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

/** The itemised invoice payload the ETA sandbox expects. */
export interface EtaDocument {
  documentType: "I";
  issuer: { type: "naturalPerson"; id: "" };
  receiver: { type: "naturalPerson" | "foreigner"; name: string };
  documentNumber: string;
  dateTimeIssued: string;
  totalSales: number;
  totalDiscount: number;
  totalAmount: number;
  taxAmount: number;
  paymentMethod: string;
  items: EtaLine[];
}

/** Piastres → pounds, two decimals, as a number (the ETA's JSON form). */
function pounds(piastres: number): number {
  return Math.round(piastres) / 100;
}

/**
 * Map a local sale to the ETA document.
 *
 * Exported separately so a test can assert the mapping without a database and
 * without a toggle: `documentNumber` is the invoice number because the ETA dedupes
 * on it, `dateTimeIssued` is the device's own time the sale happened, and the
 * totals are *derived* from the lines as well as carried, so a mismatch between
 * header and lines is visible rather than silently exported.
 */
export function buildEtaDocument(sale: SaleForEta): EtaDocument {
  const items = sale.lines.map((line) => ({
    internalCode: line.sku,
    description: line.description,
    quantity: line.qty,
    unitPrice: pounds(line.unitPrice),
    total: pounds(line.lineTotal),
  }));

  return {
    documentType: "I",
    // The real issuer id is the company's tax registration number, which an online
    // pairing will carry. Empty now, because a made-up one is worse than none.
    issuer: { type: "naturalPerson", id: "" },
    receiver: {
      type: sale.customerName ? "naturalPerson" : "foreigner",
      name: sale.customerName ?? "Cash customer",
    },
    documentNumber: sale.invoiceNumber,
    dateTimeIssued: sale.happenedAt,
    totalSales: pounds(sale.lines.reduce((n, l) => n + l.lineTotal, 0)),
    totalDiscount: pounds(sale.discount),
    totalAmount: pounds(sale.total),
    taxAmount: pounds(sale.tax),
    paymentMethod: sale.paymentMethod,
    items,
  };
}

/**
 * Deliver a document to the authority. **Not implemented**: it logs and returns.
 *
 * Phase 11 replaces this one function with a signed POST. Everything else —
 * mapping, the sale column, the toggle — stays as it is.
 */
export function deliver(document: EtaDocument): { ok: true } {
  // The document is the point of the log line: it is the payload the next phase
  // will submit, printed so a reviewer can read it.
  console.log(`[eta] STUB — not sent to the authority: ${JSON.stringify(document)}`);
  return { ok: true };
}

/** Whether the till has opted in. Read once per sale, cheap. */
export function isEtaEnabled(sqlite: LocalSqlite): boolean {
  const row = sqlite.prepare(`SELECT eta_enabled FROM device_state WHERE id = 'self'`).get() as
    | { eta_enabled: number }
    | undefined;
  return Number(row?.eta_enabled ?? 0) === 1;
}

/** Flip the toggle. Off by default; only a deliberate call turns it on. */
export function setEtaEnabled(sqlite: LocalSqlite, enabled: boolean): void {
  sqlite.prepare(`UPDATE device_state SET eta_enabled = ? WHERE id = 'self'`).run(enabled ? 1 : 0);
}

/**
 * Record the attempt against the sale.
 *
 * Always called from the sale path inside its transaction: a sale that cannot
 * write this column must not commit — the row would claim a status it does not
 * have.
 */
export function recordEtaStatus(sqlite: LocalSqlite, saleId: string, status: EtaStatus): void {
  sqlite.prepare(`UPDATE sales SET eta_status = ? WHERE id = ?`).run(status, saleId);
}

/**
 * The entry point the sale path calls.
 *
 * Answers, never throws: disabled is `null` (nothing attempted), a delivered stub
 * is `STUBBED`, and a mapping or write error is `FAILED` with the reason logged.
 * A tax-document problem must never roll back a paid sale.
 */
export function sendInvoiceToETA(sqlite: LocalSqlite, sale: SaleForEta): EtaStatus | null {
  if (!isEtaEnabled(sqlite)) return null;
  try {
    const document = buildEtaDocument(sale);
    deliver(document);
    recordEtaStatus(sqlite, sale.id, "STUBBED");
    return "STUBBED";
  } catch (error) {
    console.error(
      `[eta] FAILED for ${sale.invoiceNumber}: ${error instanceof Error ? error.message : String(error)}`,
    );
    try {
      recordEtaStatus(sqlite, sale.id, "FAILED");
    } catch {
      // A failed status write is the caller's problem; this function still answers.
    }
    return "FAILED";
  }
}
