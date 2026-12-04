/**
 * Checkout — validation and the WhatsApp hand-off.
 *
 * ## Why Zod on the client
 *
 * The API validates the order it receives, but the shopper needs to be told *which*
 * field is wrong before a round trip, and a phone number entered as "0100 123"
 * should be corrected here rather than rejected by a worker. This is a UX check, not
 * a security boundary: the API re-validates everything, and `branch_id` is checked
 * server-side against the token's tenant.
 *
 * ## The phone format
 *
 * Egyptian mobiles are 11 digits starting `01` (010/011/012/015). The local form is
 * normalised to E.164 (`+20…`) before it is sent, because the tenant's `users` and
 * orders are keyed on that shape and a mixed table is a support ticket waiting to
 * happen.
 */
import { z } from "zod";

export const CheckoutSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(120, "That name is too long."),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-()]/g, ""))
    .refine(
      (v) => /^(\+20|0020|0)?1[0125]\d{8}$/.test(v),
      "Enter a valid Egyptian mobile number, e.g. 01012345678.",
    )
    .transform((v) => {
      const digits = v.replace(/^(\+20|0020)/, "0");
      const local = digits.startsWith("0") ? digits : `0${digits}`;
      return `+20${local.slice(1)}`;
    }),
  address: z
    .string()
    .trim()
    .min(10, "Enter a full delivery address.")
    .max(400, "That address is too long."),
  branchId: z.string().uuid("Choose a branch."),
});

export type CheckoutInput = z.infer<typeof CheckoutSchema>;

/** Normalise + validate in one call, returning field errors for the form. */
export function validateCheckout(raw: {
  name: string;
  phone: string;
  address: string;
  branchId: string;
}): { ok: true; value: CheckoutInput } | { ok: false; errors: Record<string, string> } {
  const parsed = CheckoutSchema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };

  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

/** Build the `wa.me` link for a placed order. */
export function whatsappLink(
  phone: string,
  order: { orderNumber: string; total: string },
  lines: { name: string; size: string; colour: string; qty: number }[],
): string {
  const itemText = lines.map((l) => `• ${l.name} — ${l.colour} / ${l.size} × ${l.qty}`).join("\n");

  const message = [
    "Hello, I would like to confirm my order.",
    "",
    `Order: ${order.orderNumber}`,
    "",
    itemText,
    "",
    `Total: ${order.total}`,
  ].join("\n");

  const digits = phone.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
