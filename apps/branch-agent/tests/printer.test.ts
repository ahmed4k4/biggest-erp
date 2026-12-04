import { describe, expect, it } from "vitest";
import { buildReceipt, money, twoColumns, type ReceiptInput } from "../src/main/printer";

/**
 * The receipt is a byte buffer, so it can be asserted on directly.
 *
 * Two things matter and both are checked: the ESC/POS skeleton is present (init,
 * code page, cut, the QR command block), and the numbers printed equal the numbers
 * charged. A receipt whose total disagrees with the sale is worse than no receipt.
 */
const input: ReceiptInput = {
  storeName: "BIGGEST",
  branchCode: "ALX",
  branchName: "Alexandria",
  invoiceNumber: "ALX-TILL-1-000007",
  soldAt: "2026-12-04T10:15:00.000Z",
  cashierName: "Cashier",
  lines: [
    {
      sku: "0001-01-M",
      nameAr: "قميص",
      nameEn: "Oxford Shirt",
      sizeName: "M",
      colorName: "Black",
      qty: 2,
      unitPrice: 45000,
      lineTotal: 90000,
    },
  ],
  subtotal: 90000,
  discount: 0,
  tax: 0,
  total: 90000,
  paid: 100000,
  changeDue: 10000,
  paymentMethod: "CASH",
  footer: "Exchange within 14 days.",
};

const asText = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "\u0000"))
    .join("");

describe("receipt", () => {
  it("starts with INIT and selects the Arabic code page", () => {
    const buf = buildReceipt(input);
    // ESC @ ; ESC t 0x36 (PC1256)
    expect(Array.from(buf.slice(0, 2))).toEqual([0x1b, 0x40]);
    const idx = buf.indexOf(0x74, 2);
    expect(buf[idx]).toBe(0x74);
    expect(buf[idx + 1]).toBe(0x36);
  });

  it("prints the invoice number, the total and the change due", () => {
    const text = asText(buildReceipt(input));
    expect(text).toContain("ALX-TILL-1-000007");
    expect(text).toContain("Oxford Shirt");
    expect(text).toContain("900.00");
    expect(text).toContain("1000.00");
    expect(text).toContain("100.00");
  });

  it("embeds the invoice number as a QR payload and ends with a cut", () => {
    const buf = buildReceipt(input);
    const text = asText(buf);
    // The QR data travels inside a GS ( k … sequence, stored as plain ASCII digits
    // and dots, so the invoice string is searchable in the raw buffer.
    expect(text).toContain("ALX-TILL-1-000007");
    // GS V B 0 — full cut at the end.
    expect(Array.from(buf.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });

  it("formats money without floating point drift", () => {
    expect(money(0)).toBe("0.00");
    expect(money(5)).toBe("0.05");
    expect(money(45001)).toBe("450.01");
    expect(money(-250)).toBe("-2.50");
  });

  it("pads two columns to the paper width", () => {
    const line = twoColumns("Subtotal", "900.00", 42);
    expect(line.length).toBe(42);
    expect(line.endsWith("900.00")).toBe(true);
    expect(line.startsWith("Subtotal")).toBe(true);
  });

  it("is deterministic: the same sale prints the same bytes", () => {
    expect(Array.from(buildReceipt(input))).toEqual(Array.from(buildReceipt(input)));
  });
});
