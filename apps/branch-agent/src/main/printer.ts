/**
 * Receipt printing over ESC/POS (spec §7.2).
 *
 * ## Why an injected printer
 *
 * `node-thermal-printer` talks to a device handle, a network socket or a `lp`
 * spooler depending on the `PrinterTypes` you pass — and none of those exist in a
 * test run or on a developer's laptop. So the receipt is built as a **buffer of
 * printer instructions** by a pure function, and a thin adapter hands that buffer
 * to the driver. The tests assert on the buffer; the app hands it to the printer.
 *
 * ## Why the receipt is drawn, not laid out in text
 *
 * Two reasons, both from the spec: Arabic is right-to-left and needs shaping, and
 * the cut/feed commands are byte sequences, not characters. Conservative choices
 * here — one column-aligned line per item, no bidi tricks, explicit code page — are
 * what make the same buffer work on an 80 mm and a 58 mm unit.
 */

/** A printer instruction buffer, testable without hardware. */
export type ReceiptBuffer = Uint8Array;

export interface ReceiptLine {
  sku: string;
  nameAr: string;
  nameEn: string;
  sizeName: string;
  colorName: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ReceiptInput {
  /** Company name as printed at the top. */
  storeName: string;
  branchCode: string;
  branchName: string;
  invoiceNumber: string;
  /** ISO timestamp of the sale (device clock). */
  soldAt: string;
  cashierName: string;
  lines: ReceiptLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid: number;
  changeDue: number;
  paymentMethod: string;
  /** Footer line, e.g. the return policy. */
  footer?: string;
}

/** ESC/POS control bytes used below. Named so the buffer reads as intent. */
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;
const INIT = [ESC, 0x40];
const CENTER = [ESC, 0x61, 0x01];
const LEFT = [ESC, 0x61, 0x00];
const BOLD_ON = [ESC, 0x45, 0x01];
const BOLD_OFF = [ESC, 0x45, 0x00];
const DOUBLE_ON = [GS, 0x21, 0x11];
const DOUBLE_OFF = [GS, 0x21, 0x00];
/** Arabic code page 1256 (Windows Arabic) — the character set Egyptian tills use. */
const CODEPAGE_1256 = [ESC, 0x74, 0x36];
/** Feed 3 lines then full cut. */
const CUT = [GS, 0x56, 0x42, 0x00];

const enc = new TextEncoder();

/** Format piastres as `12.50` without floating point. */
export function money(piastres: number): string {
  const sign = piastres < 0 ? "-" : "";
  const abs = Math.abs(piastres);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** `left … right` across `width` columns, truncating the left side if needed. */
export function twoColumns(left: string, right: string, width = 42): string {
  const rightLen = right.length;
  const room = Math.max(1, width - rightLen - 1);
  const trimmed = left.length > room ? `${left.slice(0, Math.max(0, room - 1))}…` : left;
  return `${trimmed}${" ".repeat(Math.max(1, width - trimmed.length - rightLen))}${right}`;
}

/**
 * Build the receipt as a byte buffer.
 *
 * Deterministic: the same `ReceiptInput` always produces the same bytes, which is
 * what lets a test assert on the printed total instead of trusting a screenshot.
 */
export function buildReceipt(input: ReceiptInput): ReceiptBuffer {
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (line = "") => chunks.push(enc.encode(`${line}\n`));

  push(...INIT);
  push(...CODEPAGE_1256);

  push(...CENTER, ...BOLD_ON, ...DOUBLE_ON);
  text(input.storeName);
  push(...DOUBLE_OFF, ...BOLD_OFF);
  text(`${input.branchName} (${input.branchCode})`);
  push(...LEFT);
  text("-".repeat(42));

  text(twoColumns(`Invoice: ${input.invoiceNumber}`, ""));
  text(twoColumns(`Date: ${input.soldAt.slice(0, 19).replace("T", " ")}`, ""));
  text(twoColumns(`Cashier: ${input.cashierName}`, ""));
  text("-".repeat(42));

  for (const line of input.lines) {
    // Name on its own line (Arabic may wrap), then the numbers underneath.
    text(`${line.nameEn}`);
    text(`  ${line.sku} ${line.sizeName}/${line.colorName}`);
    text(twoColumns(`  ${line.qty} x ${money(line.unitPrice)}`, money(line.lineTotal)));
  }

  text("-".repeat(42));
  text(twoColumns("Subtotal", money(input.subtotal)));
  if (input.discount > 0) text(twoColumns("Discount", `-${money(input.discount)}`));
  if (input.tax > 0) text(twoColumns("Tax", money(input.tax)));
  push(...BOLD_ON);
  text(twoColumns("TOTAL", money(input.total)));
  push(...BOLD_OFF);
  text(twoColumns(input.paymentMethod, money(input.paid)));
  if (input.changeDue > 0) text(twoColumns("Change", money(input.changeDue)));

  push(...CENTER);
  if (input.footer) text(input.footer);
  text("Thank you");
  push(...LEFT);
  push(LF, LF, LF);

  // QR of the invoice number: the scanner-driven return flow reads it (spec §4.13).
  // `GS ( k` model 2, size 6, error correction M, store, print.
  const qr = enc.encode(input.invoiceNumber);
  const len = qr.length + 3;
  push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // model
  push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06); // module size
  push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31); // error correction M
  push(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...Array.from(qr));
  push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // print

  push(...CUT);

  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** The four things a diagnostics page can prove about a printer, one at a time. */
export type PrintSample = "receipt" | "qr" | "barcode" | "arabic";

/**
 * The hardware-test page (D-86): one receipt proving receipt, QR, barcode and
 * Arabic — **separately**.
 *
 * A single combined test is what a shop already prints, and it cannot tell a
 * cashier *which* capability is broken: a printer that renders Latin but not the
 * CODEPAGE_1256 bytes looks fine on a receipt with English lines, and one whose
 * QR module size is ignored looks fine until a scanner is held to it. So the test
 * prints four labelled sections in one job, and the screen also allows one at a
 * time — the operator picks, and the buffer says which sample it is.
 *
 * `width` follows the paper (48 columns for 80 mm, 32 for 58 mm) so the Arabic
 * block and the column-aligned totals are not clipped on the narrower roll.
 */
export function buildPrintTest(input: {
  sample: PrintSample;
  width: number;
  storeName: string;
  branchCode: string;
  /** Printed so the operator can see which interface they chose. */
  interfaceLabel: string;
  /** Seconds-resolution clock, so two runs are distinguishable on paper. */
  now: Date;
}): ReceiptBuffer {
  const width = Math.max(24, input.width);
  const chunks: Uint8Array[] = [];
  const push = (...bytes: number[]) => chunks.push(new Uint8Array(bytes));
  const text = (line = "") => chunks.push(enc.encode(`${line}\n`));

  push(...INIT);
  push(...CODEPAGE_1256);
  push(...CENTER, ...BOLD_ON, ...DOUBLE_ON);
  text(input.storeName);
  push(...DOUBLE_OFF, ...BOLD_OFF);
  text(`Printer test - ${input.sample.toUpperCase()}`);
  text(`${input.branchCode} via ${input.interfaceLabel}`);
  text(input.now.toISOString().slice(0, 19).replace("T", " "));
  push(...LEFT);
  text("-".repeat(width));

  if (input.sample === "receipt") {
    text(twoColumns("Oxford Shirt  2 x 450.00", "900.00", width));
    text(twoColumns("Chino         1 x 600.00", "600.00", width));
    text("-".repeat(width));
    push(...BOLD_ON);
    text(twoColumns("TOTAL", "1500.00", width));
    push(...BOLD_OFF);
    text(twoColumns("Cash", "1500.00", width));
    text("If these columns line up, the receipt works.");
  }

  if (input.sample === "qr") {
    text("Scan this QR with a phone:");
    push(...CENTER);
    // `GS ( k` model 2, module size chosen for the paper, error correction M.
    const payload = enc.encode(`BIGGEST-PRINTER-TEST-${input.now.getTime()}`);
    const len = payload.length + 3;
    push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, input.width >= 32 ? 0x06 : 0x04);
    push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    push(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...Array.from(payload));
    push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
    push(...LEFT);
    text("The QR decodes to BIGGEST-PRINTER-TEST-<timestamp>.");
  }

  if (input.sample === "barcode") {
    // CODE128, height 80 dots, width 3, no HRI below (the digits are printed as
    // text so a wrong symbology is visible as well as unscannable).
    text("Scan this barcode with a USB scanner:");
    push(...CENTER);
    push(GS, 0x68, 0x50); // GS h n: bar height
    push(GS, 0x77, 0x03); // GS w n: module width
    const code = "BIGGEST-TEST-0123456789";
    push(GS, 0x6b, 0x49, code.length, ...Array.from(enc.encode(code)));
    push(...LEFT);
    text(code);
  }

  if (input.sample === "arabic") {
    // Deliberately a mixed line: the Arabic is right-to-left, but the digits and
    // the total inside it are Latin. A printer whose font lacks the Latin block of
    // the Arabic face prints zeros here and looks correct on a pure-Arabic line.
    text("Arabic + Latin digits:");
    text("اختبار الطابعة — 1500.00 جنيه");
    text("الفاتورة ALX-TILL-1-000001");
    text("If the line above reads correctly, code page 1256 works.");
  }

  push(LF, LF, LF, ...CUT);

  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export interface PrinterSettings {
  /** `EPSON`/`STAR`/… as the driver expects. */
  type: string;
  /** `printer:TM-T20` (spooler/device name) or `tcp://192.168.1.50:9100`. */
  interface: string;
  /** Characters per line: 48 for 80 mm, 32 for 58 mm at the default font. */
  width?: number;
  enabled: boolean;
}

/** Only this narrow slice of the driver is needed, so it is the expected shape. */
export interface ThermalPrinterLike {
  isPrinterConnected(): Promise<boolean>;
  execute(): Promise<void>;
}

export interface PrinterAdapter {
  isConnected(): Promise<boolean>;
  print(buffer: ReceiptBuffer): Promise<void>;
}

/**
 * The real adapter, backed by `node-thermal-printer`.
 *
 * The driver is imported **inside** this factory with a dynamic `import()` so the
 * module is only loaded when a print is actually attempted: constructing it opens a
 * device or network handle, and a machine with no printer must still be able to boot
 * the till and take cash. A failed import is reported as "printer unavailable", not
 * as a crash at startup.
 */
export async function createThermalPrinterAdapter(settings: PrinterSettings): Promise<PrinterAdapter> {
  if (!settings.enabled) {
    return {
      isConnected: async () => false,
      print: async () => {
        throw new Error("Printing is disabled in settings.");
      },
    };
  }

  // The driver ships CommonJS with named exports; this shape is stable across 4.x.
  const mod = (await import("node-thermal-printer")) as unknown as {
    printer?: new (opts: { type: string; interface: string }) => ThermalDriver;
    default?: { printer?: new (opts: { type: string; interface: string }) => ThermalDriver };
  };
  const Driver = mod.printer ?? mod.default?.printer;
  if (!Driver) throw new Error("node-thermal-printer did not export a printer class.");

  const instance = new Driver({ type: settings.type.toLowerCase(), interface: settings.interface });
  return {
    async isConnected() {
      try {
        return await instance.isPrinterConnected();
      } catch {
        return false;
      }
    },
    async print(buffer) {
      // `raw` sends the exact bytes; ESC/POS commands are not text.
      instance.raw(Buffer.from(buffer));
      await instance.execute();
    },
  };
}

/** The slice of the driver this app calls. */
interface ThermalDriver {
  isPrinterConnected(): Promise<boolean>;
  raw(data: Buffer): void;
  execute(): Promise<void>;
}

/**
 * Turn the driver into this app's two-method adapter.
 *
 * `factory` is injected rather than imported at the top so that a test (and a
 * machine with no printer) can pass a stub without loading a native/hardware
 * module that may not exist there.
 */
export function createPrinterAdapter(
  settings: PrinterSettings,
  factory: (settings: PrinterSettings) => ThermalPrinterLike & { raw(data: Uint8Array): void },
): PrinterAdapter {
  const disabled = new Error("Printing is disabled in settings.");
  return {
    async isConnected() {
      if (!settings.enabled) return false;
      try {
        return await factory(settings).isPrinterConnected();
      } catch {
        return false;
      }
    },
    async print(buffer) {
      if (!settings.enabled) throw disabled;
      const printer = factory(settings);
      printer.raw(buffer);
      await printer.execute();
    },
  };
}

/** How the settings file describes the printer before anyone configures it. */
export const DEFAULT_PRINTER: PrinterSettings = {
  type: "EPSON",
  // A well-known network-printer address; a user sets their own in Settings.
  interface: "tcp://127.0.0.1:9100",
  width: 48,
  enabled: false,
};
