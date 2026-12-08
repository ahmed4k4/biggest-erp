import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  archiveFileName,
  INVENTORY_SHEET,
  SALES_SHEET,
  TRANSFERS_SHEET,
  weekDir,
  weekWindow,
  writeSheet,
  writeWeekArchive,
  readSheet,
  type Cell,
} from "../src/excel";

/**
 * The Excel archive, written and **read back**.
 *
 * A `.xlsx` is a zip of XML; a writer that "succeeds" but emits a workbook Excel
 * refuses is the failure mode this suite exists for, and asserting on the byte
 * count alone cannot see it. So every case writes a real file with the streaming
 * writer and then re-opens it with the streaming reader: the headers must be the
 * spec's headers and the row count must be what went in.
 *
 * The ISO week arithmetic is asserted separately because an off-by-one puts a
 * week's sales in the previous week's folder — and the folder is the archive.
 */

const dirs: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "biggest-excel-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function* rows(items: Record<string, Cell>[]): AsyncIterable<Record<string, Cell>> {
  for (const item of items) yield item;
}

describe("ISO week window", () => {
  it("starts on Monday 00:00 UTC and ends exactly seven days later", () => {
    const w = weekWindow(2026, 10);
    expect(w.from.getUTCDay()).toBe(1);
    expect(w.from.toISOString()).toBe("2026-03-02T00:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-03-09T00:00:00.000Z");
  });

  it("puts week 1 of 2026 in the week containing Jan 4", () => {
    const w = weekWindow(2026, 1);
    expect(w.from.toISOString()).toBe("2025-12-29T00:00:00.000Z");
  });
});

describe("archive layout", () => {
  it("writes into archive/YYYY/YYYY-MM/week-WW with a zero-padded name", () => {
    const root = tempRoot();
    const dir = weekDir(root, weekWindow(2026, 7));
    expect(dir.endsWith(join("2026", "2026-02", "week-07"))).toBe(true);
    expect(archiveFileName("sales", 7)).toBe("sales_W07.xlsx");
    expect(archiveFileName("inventory", 12)).toBe("inventory_W12.xlsx");
  });
});

describe("write then read back", () => {
  it("writes a sales sheet whose headers and row count survive the round trip", async () => {
    const root = tempRoot();
    const path = join(root, "sales.xlsx");
    const data = [
      {
        invoice: "ALX-1-0001",
        date: "2026-03-02 10:00:00",
        branch: "ALX",
        cashier: "Sara",
        state: "POSTED",
        model: "M1",
        name: "Oxford",
        size: "M",
        colour: "Black",
        qty: 2,
        unit_price: 450,
        line_total: 900,
      },
      {
        invoice: "ALX-1-0001",
        date: "2026-03-02 10:00:00",
        branch: "ALX",
        cashier: "Sara",
        state: "POSTED",
        model: "M2",
        name: "Chino",
        size: "L",
        colour: "Sand",
        qty: 1,
        unit_price: 600,
        line_total: 600,
      },
    ];

    const written = await writeSheet(path, SALES_SHEET, rows(data));
    expect(written.rows).toBe(2);
    expect(written.bytes).toBeGreaterThan(0);

    const back = await readSheet(path);
    expect(back.headers).toEqual(SALES_SHEET.columns.map((c) => c.header));
    expect(back.rowCount).toBe(2);
  });

  it("writes a header-only sheet for an empty week", async () => {
    const root = tempRoot();
    const path = join(root, "inventory.xlsx");
    await writeSheet(path, INVENTORY_SHEET, rows([]));
    const back = await readSheet(path);
    expect(back.headers).toEqual(INVENTORY_SHEET.columns.map((c) => c.header));
    expect(back.rowCount).toBe(0);
  });

  it("writes the three files for a week and no .partial remains", async () => {
    const root = tempRoot();
    const window = weekWindow(2026, 10);
    const report = await writeWeekArchive({
      archiveRoot: root,
      window,
      salesRows: rows([{ invoice: "A", qty: 1 }]),
      inventoryRows: rows([
        { model: "M1", sku: "S1", on_hand: 3 },
        { model: "M1", sku: "S2", on_hand: 0 },
      ]),
      transferRows: rows([]),
    });

    expect(report.files.map((f) => f.name)).toEqual([
      "sales_W10.xlsx",
      "inventory_W10.xlsx",
      "transfers_W10.xlsx",
    ]);
    expect(report.files.map((f) => f.rows)).toEqual([1, 2, 0]);
    expect(readdirSync(report.dir).sort()).toEqual([
      "inventory_W10.xlsx",
      "sales_W10.xlsx",
      "transfers_W10.xlsx",
    ]);
    for (const file of report.files) {
      expect(statSync(join(report.dir, file.name)).size).toBeGreaterThan(0);
    }
    expect((await readSheet(join(report.dir, "transfers_W10.xlsx"))).headers).toEqual(
      TRANSFERS_SHEET.columns.map((c) => c.header),
    );
  });
});
