/**
 * The weekly Excel archive (spec §5).
 *
 * ## What it writes
 *
 *     archive/YYYY/YYYY-MM/week-WW/sales_Wxx.xlsx
 *     archive/YYYY/YYYY-MM/week-WW/inventory_Wxx.xlsx
 *     archive/YYYY/YYYY-MM/week-WW/transfers_Wxx.xlsx
 *
 * ## Why streaming, and why a row per line
 *
 * The spec's own arithmetic is that one worksheet holds about a million rows; a busy
 * month of sales lines crosses that. `exceljs`'s streaming writer keeps a bounded
 * amount of memory regardless of row count, so the service can export a year without
 * the head-office PC swapping.
 *
 * A sale is exported **one row per line**, not per sale: a pivot on model, size or
 * colour is the reason these files exist, and a per-sale row would force a second
 * export to answer the first question anyone asks of it.
 *
 * ## Why the file is written to `.partial` first
 *
 * A `.xlsx` is a zip; a process killed mid-write leaves a file that opens as corrupt.
 * The writer closes the workbook, then renames — so a crash leaves a `.partial` that
 * the next run overwrites, never a `.xlsx` that looks like a good archive.
 */
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";

/** The window a week covers: `from` inclusive, `to` exclusive, both ISO strings. */
export interface WeekWindow {
  year: number;
  week: number;
  from: Date;
  to: Date;
}

/** Monday 00:00 UTC → next Monday 00:00 UTC, for an ISO week number. */
export function weekWindow(year: number, week: number): WeekWindow {
  // Jan 4 is always in week 1 (ISO-8601), so it anchors the arithmetic.
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));

  const from = new Date(week1Monday);
  from.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  const to = new Date(from);
  to.setUTCDate(from.getUTCDate() + 7);
  return { year, week, from, to };
}

/** `archive/YYYY/YYYY-MM/week-WW`, created on demand. */
export function weekDir(archiveRoot: string, window: WeekWindow): string {
  const month = `${window.year}-${String(window.from.getUTCMonth() + 1).padStart(2, "0")}`;
  const dir = join(
    archiveRoot,
    String(window.year),
    month,
    `week-${String(window.week).padStart(2, "0")}`,
  );
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export function archiveFileName(prefix: "sales" | "inventory" | "transfers", week: number): string {
  return `${prefix}_W${String(week).padStart(2, "0")}.xlsx`;
}

/** One row of any of the three sheets. */
export type Cell = string | number | null;

export interface SheetSpec {
  name: string;
  columns: { header: string; key: string; width: number }[];
}

/**
 * Write one sheet by streaming `rows` into `path`.
 *
 * `rows` is an async iterable so the caller can page a cursor into it; nothing here
 * holds more than one batch. The function is generic over the row object because the
 * three reports share the writer and differ only in their columns.
 */
export async function writeSheet(
  path: string,
  sheet: SheetSpec,
  rows: AsyncIterable<Record<string, Cell>>,
): Promise<{ rows: number; bytes: number }> {
  const partial = `${path}.partial`;
  const options = {
    filename: partial,
    useStyles: false,
    useSharedStrings: false,
  };

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter(options);
  const worksheet = workbook.addWorksheet(sheet.name);
  worksheet.columns = sheet.columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  let count = 0;
  for await (const row of rows) {
    worksheet.addRow(row).commit();
    count += 1;
  }
  worksheet.commit();
  await workbook.commit();

  // The stream writer closes asynchronously; the rename waits for the file to exist.
  renameSync(partial, path);
  const bytes = statSync(path).size;

  if (bytes === 0) {
    rmSync(path, { force: true });
    throw new Error(`excel export produced an empty file: ${path}`);
  }
  return { rows: count, bytes };
}

/**
 * Read a written sheet back, for a test (and for the "verify" button the dashboard
 * could grow later). Streaming-read keeps the same memory promise as the writer.
 */
export async function readSheet(path: string): Promise<{ headers: string[]; rowCount: number }> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    entries: "emit",
    sharedStrings: "cache",
    worksheets: "emit",
  } as unknown as ExcelJS.stream.xlsx.WorkbookStreamReaderOptions);

  let headers: string[] = [];
  let rowCount = 0;

  for await (const worksheet of workbook) {
    for await (const row of worksheet) {
      rowCount += 1;
      if (rowCount === 1) {
        headers = (row.values as unknown[]).slice(1).map((v) => String(v ?? ""));
      }
    }
  }
  return { headers, rowCount: Math.max(0, rowCount - 1) };
}

/* ─────────────────────────── the three reports ──────────────────────────── */

export const SALES_SHEET: SheetSpec = {
  name: "Sales",
  columns: [
    { header: "Invoice", key: "invoice", width: 28 },
    { header: "Date", key: "date", width: 20 },
    { header: "Branch", key: "branch", width: 10 },
    { header: "Cashier", key: "cashier", width: 20 },
    { header: "State", key: "state", width: 12 },
    { header: "Model", key: "model", width: 14 },
    { header: "Name", key: "name", width: 28 },
    { header: "Size", key: "size", width: 8 },
    { header: "Colour", key: "colour", width: 12 },
    { header: "Qty", key: "qty", width: 8 },
    { header: "Unit price", key: "unit_price", width: 14 },
    { header: "Line total", key: "line_total", width: 14 },
  ],
};

export const INVENTORY_SHEET: SheetSpec = {
  name: "Inventory",
  columns: [
    { header: "Model", key: "model", width: 14 },
    { header: "Name", key: "name", width: 30 },
    { header: "SKU", key: "sku", width: 20 },
    { header: "Size", key: "size", width: 8 },
    { header: "Colour", key: "colour", width: 12 },
    { header: "Branch", key: "branch", width: 10 },
    { header: "Warehouse", key: "warehouse", width: 16 },
    { header: "On hand", key: "on_hand", width: 12 },
  ],
};

export const TRANSFERS_SHEET: SheetSpec = {
  name: "Transfers",
  columns: [
    { header: "Reference", key: "reference", width: 24 },
    { header: "State", key: "state", width: 14 },
    { header: "From", key: "from", width: 16 },
    { header: "To", key: "to", width: 16 },
    { header: "Created", key: "created", width: 20 },
    { header: "SKU", key: "sku", width: 20 },
    { header: "Qty sent", key: "qty_sent", width: 10 },
    { header: "Qty received", key: "qty_received", width: 14 },
  ],
};

export interface ArchiveReport {
  week: number;
  dir: string;
  files: { name: string; rows: number; bytes: number }[];
}

/**
 * Write the three files for a window.
 *
 * The row sources are injected so this file has no database code: the caller pages a
 * cursor and yields rows, and a test yields a handful. That is what makes the
 * streaming path testable without Postgres.
 */
export async function writeWeekArchive(input: {
  archiveRoot: string;
  window: WeekWindow;
  salesRows: AsyncIterable<Record<string, Cell>>;
  inventoryRows: AsyncIterable<Record<string, Cell>>;
  transferRows: AsyncIterable<Record<string, Cell>>;
}): Promise<ArchiveReport> {
  const dir = weekDir(input.archiveRoot, input.window);
  const files: ArchiveReport["files"] = [];

  const targets = [
    { prefix: "sales" as const, sheet: SALES_SHEET, rows: input.salesRows },
    { prefix: "inventory" as const, sheet: INVENTORY_SHEET, rows: input.inventoryRows },
    { prefix: "transfers" as const, sheet: TRANSFERS_SHEET, rows: input.transferRows },
  ];

  for (const target of targets) {
    const name = archiveFileName(target.prefix, input.window.week);
    const result = await writeSheet(join(dir, name), target.sheet, target.rows);
    files.push({ name, rows: result.rows, bytes: result.bytes });
  }

  return { week: input.window.week, dir, files };
}

/** Streaming writer needs a real path; a test passes a temp dir. */
export function ensureArchiveRoot(root: string): string {
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  return root;
}
