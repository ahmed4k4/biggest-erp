import { describe, expect, it } from "vitest";
import { formatInvoiceNumber, formatInvoiceNumberOrThrow } from "../invoice-number";

const SPEC = { template: "{branch}-{device}-{seq:06d}" };

describe("formatInvoiceNumber", () => {
  it("renders the spec's own example with zero padding", () => {
    const result = formatInvoiceNumber(SPEC, { branch: "CAA", device: "DEV1", seq: 42 });
    expect(result).toEqual({ ok: true, value: "CAA-DEV1-000042" });
  });

  it("keeps a literal prefix and an uncommon separator", () => {
    const result = formatInvoiceNumber(
      { template: "INV/{branch}/{device}/{seq}" },
      { branch: "ALX", device: "T2", seq: 7 },
    );
    expect(result).toEqual({ ok: true, value: "INV/ALX/T2/7" });
  });

  it("pads to the declared width, and beyond it keeps every digit", () => {
    expect(
      formatInvoiceNumber({ template: "{seq:04d}" }, { branch: "A", device: "B", seq: 9 }),
    ).toEqual({ ok: true, value: "0009" });
    expect(
      formatInvoiceNumber({ template: "{seq:04d}" }, { branch: "A", device: "B", seq: 123456 }),
    ).toEqual({ ok: true, value: "123456" });
  });

  it("falls back to branch-device-seq when the template is empty", () => {
    const result = formatInvoiceNumber(
      { template: "", separator: "/" },
      { branch: "CAA", device: "D", seq: 3 },
    );
    expect(result).toEqual({ ok: true, value: "CAA/D/000003" });
  });

  it("rejects a template with no token", () => {
    const result = formatInvoiceNumber(
      { template: "FIXED-NUMBER" },
      { branch: "A", device: "B", seq: 1 },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("BAD_TEMPLATE");
  });

  it("rejects a negative or fractional sequence", () => {
    expect(formatInvoiceNumber(SPEC, { branch: "A", device: "B", seq: -1 }).ok).toBe(false);
    expect(formatInvoiceNumber(SPEC, { branch: "A", device: "B", seq: 1.5 }).ok).toBe(false);
  });

  it("rejects a missing branch or device", () => {
    expect(formatInvoiceNumber(SPEC, { branch: "", device: "B", seq: 1 }).ok).toBe(false);
    expect(formatInvoiceNumber(SPEC, { branch: "A", device: "", seq: 1 }).ok).toBe(false);
  });

  it("has a throwing convenience wrapper for seed scripts", () => {
    expect(formatInvoiceNumberOrThrow(SPEC, { branch: "CAA", device: "D", seq: 1 })).toBe(
      "CAA-D-000001",
    );
    expect(() => formatInvoiceNumberOrThrow(SPEC, { branch: "", device: "D", seq: 1 })).toThrow(
      /MISSING_PART/,
    );
  });

  it("is pure: the same input always yields the same string", () => {
    const a = formatInvoiceNumber(SPEC, { branch: "CAA", device: "DEV1", seq: 99 });
    const b = formatInvoiceNumber(SPEC, { branch: "CAA", device: "DEV1", seq: 99 });
    expect(a).toEqual(b);
  });

  it("treats a non-string template as missing rather than throwing", () => {
    // A settings row read from JSON can carry null/undefined; the formatter must
    // degrade to the documented default instead of crashing a print path.
    const result = formatInvoiceNumber(
      { template: undefined as unknown as string },
      { branch: "CAA", device: "D", seq: 5 },
    );
    expect(result).toEqual({ ok: true, value: "CAA-D-000005" });
  });

  it("leaves an unrecognised brace group untouched", () => {
    const result = formatInvoiceNumber(
      { template: "{branch}-{year}-{seq}" },
      { branch: "CAA", device: "D", seq: 1 },
    );
    expect(result).toEqual({ ok: true, value: "CAA-{year}-1" });
  });
});
