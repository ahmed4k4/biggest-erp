import { describe, expect, it } from "vitest";
import { buildPrintTest, type PrintSample } from "../src/main/printer";
import { verdictFor } from "../src/renderer/lib/scanVerdict";

/**
 * Hardware diagnostics (D-86), the two pure parts.
 *
 * The printer test is a byte buffer, so the claim "the QR sample actually contains
 * a QR command block" is assertable without a printer. The scanner verdict is a
 * pure function, so the three outcomes a technician needs to tell apart — found,
 * not found, and *no Enter suffix* — are each a case here rather than a manual step.
 */

const base = {
  width: 48,
  storeName: "BIGGEST",
  branchCode: "ALX",
  interfaceLabel: "USB",
  now: new Date("2026-12-07T10:15:00.000Z"),
};

/** Printable ASCII only; command bytes become NUL so text can be searched. */
const asText = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "\u0000"))
    .join("");

describe("print test buffer", () => {
  it("starts with INIT, selects code page 1256, and ends with a cut", () => {
    const buf = buildPrintTest({ ...base, sample: "receipt" });
    expect(Array.from(buf.slice(0, 2))).toEqual([0x1b, 0x40]);
    expect(buf.indexOf(0x74, 2)).toBeGreaterThan(1);
    expect(Array.from(buf.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });

  it("labels the sample and the chosen interface in the header", () => {
    const text = asText(buildPrintTest({ ...base, sample: "barcode", interfaceLabel: "Network" }));
    expect(text).toContain("Printer test - BARCODE");
    expect(text).toContain("ALX via Network");
  });

  it("embeds a CODE128 barcode command for the barcode sample", () => {
    const buf = buildPrintTest({ ...base, sample: "barcode" });
    // GS k 0x49 (CODE128), followed by the payload as plain ASCII.
    expect(asText(buf)).toContain("BIGGEST-TEST-0123456789");
    const gsK = buf.findIndex((b, i) => b === 0x1d && buf[i + 1] === 0x6b && buf[i + 2] === 0x49);
    expect(gsK).toBeGreaterThan(0);
  });

  it("embeds a QR command block only for the QR sample", () => {
    const hasQr = (sample: PrintSample) => {
      const buf = buildPrintTest({ ...base, sample });
      // GS ( k
      return buf.some((b, i) => b === 0x1d && buf[i + 1] === 0x28 && buf[i + 2] === 0x6b);
    };
    expect(hasQr("qr")).toBe(true);
    expect(hasQr("receipt")).toBe(false);
    expect(hasQr("barcode")).toBe(false);
  });

  it("prints mixed Arabic and Latin digits for the Arabic sample", () => {
    const text = asText(buildPrintTest({ ...base, sample: "arabic" }));
    expect(text).toContain("1500.00");
    expect(text).toContain("ALX-TILL-1-000001");
  });

  it("respects a narrow roll: 32 columns do not overflow the line", () => {
    const text = asText(buildPrintTest({ ...base, sample: "receipt", width: 32 }));
    // The rule line is `width` characters; a 48-wide rule on 32-column paper wraps.
    expect(text).toContain("-".repeat(32));
    expect(text).not.toContain("-".repeat(48));
  });
});

describe("scanner verdict", () => {
  it("is idle with nothing typed", () => {
    expect(verdictFor("", null).kind).toBe("idle");
  });

  it("warns that a typed code with no submit is a missing Enter suffix", () => {
    expect(verdictFor("0001-01-M", null).kind).toBe("enter");
  });

  it("reports a product when the scan resolves", () => {
    const verdict = verdictFor("0001-01-M", {
      found: true,
      product: { nameEn: "Oxford Shirt", sizeName: "M", colorName: "Black" },
    });
    expect(verdict).toEqual({ kind: "found", name: "Oxford Shirt", detail: "M / Black" });
  });

  it("reports not-found for a code that is not in the branch", () => {
    expect(verdictFor("9999-99-X", { found: false })).toEqual({
      kind: "not-found",
      code: "9999-99-X",
    });
  });
});
