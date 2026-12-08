import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDS, makeTestDb, seedBranch, type TestDb } from "./fixtures";
import { createDb } from "../src/db/migrate";
import { createLocalSale } from "../src/main/sales";
import {
  buildEtaDocument,
  isEtaEnabled,
  recordEtaStatus,
  sendInvoiceToETA,
  setEtaEnabled,
  type SaleForEta,
} from "../src/main/eta";

/**
 * The ETA stub (D-86).
 *
 * Three claims, each a test:
 *   1. The mapping is the document the authority will receive — totals derived
 *      from the lines, piastres turned into pounds, the invoice number as the id.
 *   2. The toggle is honoured: off means no status write and no work at all.
 *   3. `sendInvoiceToETA` answers and never throws — a tax rail must not be able to
 *      roll back a paid sale.
 */
const sale: SaleForEta = {
  id: "sale-1",
  invoiceNumber: "ALX-TILL-1-000001",
  total: 95000,
  tax: 5000,
  discount: 0,
  happenedAt: "2026-12-07T10:00:00.000Z",
  paymentMethod: "CASH",
  customerName: null,
  lines: [
    { sku: "0001-01-M", description: "0001-01-M", qty: 2, unitPrice: 45000, lineTotal: 90000 },
  ],
};

describe("ETA document mapping", () => {
  it("exports pounds, not piastres, and derives the sales total from the lines", () => {
    const doc = buildEtaDocument(sale);
    expect(doc.documentType).toBe("I");
    expect(doc.documentNumber).toBe("ALX-TILL-1-000001");
    expect(doc.totalSales).toBe(900);
    expect(doc.totalAmount).toBe(950);
    expect(doc.taxAmount).toBe(50);
    expect(doc.items[0]).toEqual({
      internalCode: "0001-01-M",
      description: "0001-01-M",
      quantity: 2,
      unitPrice: 450,
      total: 900,
    });
  });

  it("marks a sale with no customer as a foreigner and still names the receiver", () => {
    expect(buildEtaDocument(sale).receiver).toEqual({ type: "foreigner", name: "Cash customer" });
    expect(buildEtaDocument({ ...sale, customerName: "Sara" }).receiver.type).toBe("naturalPerson");
  });

  it("keeps the issuer id empty rather than inventing a tax registration number", () => {
    expect(buildEtaDocument(sale).issuer.id).toBe("");
  });
});

describe("ETA toggle and status", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = makeTestDb();
    await seedBranch(t);
  });
  afterAll(() => t.cleanup());

  it("is off by default and can be flipped both ways", () => {
    expect(isEtaEnabled(t.sqlite)).toBe(false);
    setEtaEnabled(t.sqlite, true);
    expect(isEtaEnabled(t.sqlite)).toBe(true);
    setEtaEnabled(t.sqlite, false);
    expect(isEtaEnabled(t.sqlite)).toBe(false);
  });

  it("does nothing at all when the toggle is off", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const status = sendInvoiceToETA(t.sqlite, sale);
    expect(status).toBeNull();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("logs the document and records STUBBED when enabled", () => {
    setEtaEnabled(t.sqlite, true);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    // A real sale row so the status update has a target.
    const result = createLocalSale(t.sqlite, t.db, {
      companyId: IDS.company,
      branchId: IDS.branch,
      warehouseId: IDS.warehouse,
      deviceId: IDS.device,
      deviceLabel: "TILL-1",
      branchCode: "ALX",
      cashierId: IDS.cashier,
      paymentMethod: "CASH",
      lines: [{ variantId: IDS.variantM, qty: 1, unitPrice: 45000 }],
    });
    expect(result.etaStatus).toBe("STUBBED");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("[eta] STUB"));
    const row = t.sqlite
      .prepare(`SELECT eta_status FROM sales WHERE id = ?`)
      .get(result.saleId) as {
      eta_status: string | null;
    };
    expect(row.eta_status).toBe("STUBBED");
    log.mockRestore();
    setEtaEnabled(t.sqlite, false);
  });
});

describe("migration 2", () => {
  it("adds eta_status to an existing version-1 database and keeps its rows", () => {
    const dir = mkdtempSync(join(tmpdir(), "biggest-mig2-"));
    try {
      const path = join(dir, "branch.db");
      // Build a v1 database by hand: schema as it shipped before this phase.
      const old = createDb(path);
      old.sqlite.exec(`ALTER TABLE sales DROP COLUMN eta_status;`);
      old.sqlite.pragma("user_version = 1");
      old.sqlite
        .prepare(
          `INSERT INTO sales (id, company_id, branch_id, warehouse_id, invoice_number, invoice_seq,
             subtotal, total, paid, client_uuid, happened_at_device, created_at)
           VALUES ('s1',?,?,?, 'X-1-000001', 1, 100, 100, 100, 'u1', '2026-12-01', '2026-12-01')`,
        )
        .run(IDS.company, IDS.branch, IDS.warehouse);
      old.sqlite.close();

      // Now upgrade through the normal entry point.
      const upgraded = createDb(path);
      expect(upgraded.sqlite.pragma("user_version", { simple: true })).toBe(2);
      const row = upgraded.sqlite.prepare(`SELECT eta_status FROM sales WHERE id = 's1'`).get() as {
        eta_status: string | null;
      };
      expect(row.eta_status).toBeNull();
      recordEtaStatus(upgraded.sqlite, "s1", "FAILED");
      const after = upgraded.sqlite
        .prepare(`SELECT eta_status FROM sales WHERE id = 's1'`)
        .get() as { eta_status: string };
      expect(after.eta_status).toBe("FAILED");
      upgraded.sqlite.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
