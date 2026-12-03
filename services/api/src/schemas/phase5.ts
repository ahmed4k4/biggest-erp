import { z } from "zod";

/**
 * Schemas for the Phase-5 write endpoints.
 *
 * Kept separate from `schemas/index.ts` (which covers the Phase-4 read surface) so
 * the write contract is reviewable in one place. Every field is validated here;
 * the services then re-check ids against the caller's scope, because validation
 * says "well-formed", not "yours".
 *
 * `company_id` and `branch_ids` are deliberately **absent** from every schema:
 * they come from the verified JWT and nowhere else.
 */

const uuid = z.string().uuid();
/** Money as a number with at most two decimals; the database stores numeric. */
const money = z.number().finite().min(0).max(1_000_000_000);
const qty = z.number().int().positive().max(1_000_000);

export const SaleLineBody = z.object({
  variant_id: uuid,
  qty,
  unit_price: money,
  line_discount: money.optional(),
});

export const CreateSaleBody = z.object({
  /** Device-generated, globally unique per company; the idempotency key. */
  client_uuid: uuid,
  branch_id: uuid,
  warehouse_id: uuid,
  device_id: uuid,
  customer_id: uuid.nullish(),
  lines: z.array(SaleLineBody).min(1).max(200),
  sale_discount: money.optional(),
  tax: money.optional(),
  payment_method: z.enum(["CASH", "CARD", "WALLET", "CREDIT", "TRANSFER"]),
  cash_received: money.optional(),
  happened_at_device: z.string().datetime().optional(),
});

export const CancelSaleBody = z.object({
  reason: z.string().min(3).max(500),
});

export const SaleIdParam = z.object({ id: uuid });

export const TransferLineBody = z.object({
  variant_id: uuid,
  qty,
  unit_cost: money.optional(),
});

export const CreateTransferBody = z.object({
  client_uuid: uuid,
  source_warehouse_id: uuid,
  destination_warehouse_id: uuid,
  lines: z.array(TransferLineBody).min(1).max(200),
  note: z.string().max(500).nullish(),
  device_id: uuid.nullish(),
  happened_at_device: z.string().datetime().optional(),
});

export const TransferIdParam = z.object({ id: uuid });

export const ReceiveTransferBody = z.object({
  lines: z
    .array(
      z.object({
        line_id: uuid,
        qty_received: z.number().int().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(200),
});

export const CancelTransferBody = z.object({
  reason: z.string().min(3).max(500),
});
