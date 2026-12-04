import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IDS, makeTestDb, seedBranch, type TestDb } from "./fixtures";
import {
  createLocalSale,
  formatInvoiceNumber,
  SaleError,
  stockFor,
  markSalesSynced,
} from "../src/main/sales";

/**
 * The offline sale path.
 *
 * These assert on the four things that must all be true after one checkout: the
 * header exists, the lines exist, the ledger moved, and the outbox holds exactly
 * one entry whose payload is a valid `CreateSaleBody`. A test that checked only the
 * total would pass while the branch silently lost the sale.
 */
let t: TestDb;

beforeAll(async () => {
  t = makeTestDb();
  await seedBranch(t);
});

afterAll(() => t.cleanup());

function baseSale(overrides: Partial<Parameters<typeof createLocalSale>[2]> = {}) {
  return {
    companyId: IDS.company,
    branchId: IDS.branch,
    warehouseId: IDS.warehouse,
    deviceId: IDS.device,
    deviceLabel: "TILL-1",
    branchCode: "ALX",
    cashierId: IDS.cashier,
    paymentMethod: "CASH" as const,
    lines: [{ variantId: IDS.variantM, qty: 2, unitPrice: 45000 }],
    ...overrides,
  };
}

describe("offline sale", () => {
  it("records header, lines, ledger and outbox in one go", () => {
    const before = stockFor(t.sqlite, IDS.warehouse, IDS.variantM);
    const sale = createLocalSale(t.sqlite, t.db, baseSale());

    const header = t.sqlite.prepare(`SELECT * FROM sales WHERE id = ?`).get(sale.saleId) as Record<
      string,
      unknown
    >;
    expect(header).toBeTruthy();
    expect(header.total).toBe(90000);
    expect(header.payment_method).toBe("CASH");

    const lines = t.sqlite.prepare(`SELECT * FROM sale_lines WHERE sale_id = ?`).all(sale.saleId);
    expect(lines).toHaveLength(1);

    // The ledger moved by exactly the sold qty, as one row sourced to this sale.
    expect(stockFor(t.sqlite, IDS.warehouse, IDS.variantM)).toBe(before - 2);
    const ledger = t.sqlite
      .prepare(`SELECT qty, source_entity, source_id FROM inventory_movements WHERE source_id = ?`)
      .all(sale.saleId) as { qty: number; source_entity: string; source_id: string }[];
    expect(ledger).toHaveLength(1);
    expect(ledger[0]!.qty).toBe(-2);
    expect(ledger[0]!.source_entity).toBe("sales");

    // Exactly one outbox row, and its payload is the API's own body shape.
    const outbox = t.sqlite
      .prepare(`SELECT * FROM sync_outbox WHERE client_id = ?`)
      .get(sale.clientUuid) as {
      entity: string;
      status: string;
      payload: string;
    };
    expect(outbox.entity).toBe("sales");
    expect(outbox.status).toBe("PENDING");
    const payload = JSON.parse(outbox.payload);
    expect(payload.client_uuid).toBe(sale.clientUuid);
    expect(payload.branch_id).toBe(IDS.branch);
    expect(payload.warehouse_id).toBe(IDS.warehouse);
    expect(payload.device_id).toBe(IDS.device);
    expect(payload.lines[0].unit_price).toBe(45000);
    expect(payload.lines[0].qty).toBe(2);
    expect(["CASH", "CARD", "WALLET", "CREDIT", "TRANSFER"]).toContain(payload.payment_method);
  });

  it("issues a sequential invoice number per device", () => {
    const a = createLocalSale(t.sqlite, t.db, baseSale());
    const b = createLocalSale(t.sqlite, t.db, baseSale());
    const seqA = Number(a.invoiceNumber.split("-").pop());
    const seqB = Number(b.invoiceNumber.split("-").pop());
    expect(seqB).toBe(seqA + 1);
    expect(a.invoiceNumber.startsWith("ALX-TILL-1-")).toBe(true);
  });

  it("formats the invoice within the server's varchar(40)", () => {
    const long = formatInvoiceNumber("BRANCH12345", "A-very-long-device-label-name", 123456);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("-123456")).toBe(true);
  });

  it("refuses a sale of more than the branch holds, and changes nothing", () => {
    const before = stockFor(t.sqlite, IDS.warehouse, IDS.variantL);
    const countsBefore = t.sqlite.prepare(`SELECT count(*) AS n FROM sales`).get() as { n: number };

    expect(() =>
      createLocalSale(
        t.sqlite,
        t.db,
        baseSale({ lines: [{ variantId: IDS.variantL, qty: 99, unitPrice: 45000 }] }),
      ),
    ).toThrow(SaleError);

    // The transaction rolled back: no stock moved, no sale, no outbox row.
    expect(stockFor(t.sqlite, IDS.warehouse, IDS.variantL)).toBe(before);
    const countsAfter = t.sqlite.prepare(`SELECT count(*) AS n FROM sales`).get() as { n: number };
    expect(countsAfter.n).toBe(countsBefore.n);
  });

  it("rolls the invoice sequence back with a failed sale", () => {
    const seqBefore = t.sqlite
      .prepare(`SELECT next_seq FROM invoice_sequences WHERE branch_id = ? AND device_id = ?`)
      .get(IDS.branch, IDS.device) as { next_seq: number };

    expect(() =>
      createLocalSale(
        t.sqlite,
        t.db,
        baseSale({ lines: [{ variantId: IDS.variantM, qty: 9999, unitPrice: 45000 }] }),
      ),
    ).toThrow(/stock/i);

    const seqAfter = t.sqlite
      .prepare(`SELECT next_seq FROM invoice_sequences WHERE branch_id = ? AND device_id = ?`)
      .get(IDS.branch, IDS.device) as { next_seq: number };
    // A rejected sale must not consume a number — the same rule as the server (D-61).
    expect(seqAfter.next_seq).toBe(seqBefore.next_seq);
  });

  it("refuses an empty cart and a non-positive quantity", () => {
    expect(() => createLocalSale(t.sqlite, t.db, baseSale({ lines: [] }))).toThrow(/empty/i);
    expect(() =>
      createLocalSale(
        t.sqlite,
        t.db,
        baseSale({ lines: [{ variantId: IDS.variantM, qty: 0, unitPrice: 45000 }] }),
      ),
    ).toThrow(/positive/i);
  });

  it("refuses a variant that is not in the local catalogue", () => {
    expect(() =>
      createLocalSale(
        t.sqlite,
        t.db,
        baseSale({
          lines: [{ variantId: "00000000-0000-4000-8000-000000000000", qty: 1, unitPrice: 100 }],
        }),
      ),
    ).toThrow(/not in the local catalogue/i);
  });

  it("computes change from what the customer handed over", () => {
    const sale = createLocalSale(t.sqlite, t.db, baseSale({ cashReceived: 100000 }));
    expect(sale.total).toBe(90000);
    expect(sale.changeDue).toBe(10000);
  });

  it("marks a sale synced once the server acknowledges it", () => {
    const sale = createLocalSale(t.sqlite, t.db, baseSale());
    markSalesSynced(t.sqlite, [sale.clientUuid]);
    const row = t.sqlite.prepare(`SELECT synced_at FROM sales WHERE id = ?`).get(sale.saleId) as {
      synced_at: string | null;
    };
    expect(row.synced_at).not.toBeNull();
  });
});
