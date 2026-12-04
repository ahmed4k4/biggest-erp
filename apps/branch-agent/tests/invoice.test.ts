import { describe, expect, it } from "vitest";
import { formatInvoiceNumber } from "../src/main/sales";

/**
 * The invoice number is the one string a sale is identified by — printed on the
 * receipt, scanned back for a return, and matched against the server's copy.
 *
 * These pin the two contracts the server depends on: the shape
 * `<branch>-<label>-<seq>` and a total length inside `varchar(40)`. A device label
 * is user-chosen text, so the clamp has to hold for anything a shop might type.
 */
describe("invoice number", () => {
  it("uses the branch, the device label and a six-digit sequence", () => {
    expect(formatInvoiceNumber("ALX", "TILL-1", 7)).toBe("ALX-TILL-1-000007");
  });

  it("stays inside the server's varchar(40) for any label", () => {
    const long = formatInvoiceNumber("ALEXANDRIA", "Front-Counter-Device-Number-Two", 999999);
    expect(long.length).toBeLessThanOrEqual(40);
  });

  it("keeps the sequence readable at the end", () => {
    const n = formatInvoiceNumber("CAI", "TILL-9", 123456);
    expect(n.endsWith("123456")).toBe(true);
  });
});
