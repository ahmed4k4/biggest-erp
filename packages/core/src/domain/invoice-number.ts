/**
 * Invoice-number formatting — spec §4.13 («الرقم (ببادئة الفرع والجهاز)»).
 *
 * The number is a *presentation* of three facts that are stored separately:
 * the branch, the device and a device-local sequence. Formatting is therefore a
 * pure function of a spec and those three values — it never allocates anything.
 * Allocation is the database's job (`next_invoice_seq`, D-37), because two
 * offline devices must never be handed the same number.
 *
 * Pure: no I/O, no clock, no randomness.
 */

export interface InvoiceNumberSpec {
  /** e.g. `'{branch}-{device}-{seq:06d}'`. */
  template: string;
  /** Fallback separator if the template is empty. */
  separator?: string;
}

export interface InvoiceNumberParts {
  branch: string;
  device: string;
  seq: number;
}

export type FormatResult =
  | { ok: true; value: string }
  | { ok: false; code: "BAD_TEMPLATE" | "BAD_SEQ" | "MISSING_PART"; message: string };

const TOKEN = /\{(branch|device|seq)(?::([0-9]*d))?\}/g;

/**
 * Format an invoice number.
 *
 * Supported tokens: `{branch}`, `{device}`, `{seq}`, `{seq:06d}` (zero-padded to
 * at least 6 digits). Unknown text is copied verbatim, so a literal `INV/` prefix
 * works without escaping.
 */
export function formatInvoiceNumber(
  spec: InvoiceNumberSpec,
  parts: InvoiceNumberParts,
): FormatResult {
  const template = spec.template;

  if (typeof template !== "string" || template.length === 0) {
    // A missing template degrades to a predictable default rather than throwing.
    return formatInvoiceNumber(
      { template: `{branch}${spec.separator ?? "-"}{device}${spec.separator ?? "-"}{seq:06d}` },
      parts,
    );
  }

  if (!Number.isInteger(parts.seq) || parts.seq < 0) {
    return {
      ok: false,
      code: "BAD_SEQ",
      message: `seq must be a non-negative integer, got ${parts.seq}`,
    };
  }
  if (!parts.branch) {
    return { ok: false, code: "MISSING_PART", message: "branch is required" };
  }
  if (!parts.device) {
    return { ok: false, code: "MISSING_PART", message: "device is required" };
  }

  let sawToken = false;

  const value = template.replace(TOKEN, (_match, name: string, pad: string | undefined) => {
    sawToken = true;
    if (name === "branch") return parts.branch;
    if (name === "device") return parts.device;
    const width = pad ? Number(pad.replace("d", "")) : 0;
    return width > 0 ? String(parts.seq).padStart(width, "0") : String(parts.seq);
  });

  if (!sawToken) {
    return {
      ok: false,
      code: "BAD_TEMPLATE",
      message: `template "${template}" contains no {branch}/{device}/{seq} token`,
    };
  }

  return { ok: true, value };
}

/** Convenience for callers that would otherwise unwrap a discriminated union. */
export function formatInvoiceNumberOrThrow(
  spec: InvoiceNumberSpec,
  parts: InvoiceNumberParts,
): string {
  const result = formatInvoiceNumber(spec, parts);
  if (!result.ok) {
    throw new Error(
      `formatInvoiceNumber(${JSON.stringify(parts)}): ${result.code} — ${result.message}`,
    );
  }
  return result.value;
}
