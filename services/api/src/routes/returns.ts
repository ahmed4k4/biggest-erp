import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requireAnyPermission } from "../rbac/middleware";
import { limitWrite } from "../middleware/rate-limit";
import { getReturn, listReturnsForSale, processReturn } from "../services/returns";

/**
 * Returns (Phase 6).
 *
 * Mounted at `/v1/sales/:id/returns` — a return belongs to a sale, and the URL
 * says so. A cashier taking goods back is the common case, so the gate admits
 * `sales.write` as well as `returns.write`.
 */
export const returnRoutes = new Hono<AppEnv>();

const SaleIdParam = z.object({ id: z.string().uuid() });
const ReturnIdParam = z.object({ returnId: z.string().uuid() });

const ReturnBody = z.object({
  lines: z
    .array(
      z.object({
        sale_line_id: z.string().uuid(),
        qty: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(100),
  reason: z.string().min(5).max(500),
  client_uuid: z.string().uuid(),
});

const IdempotencyHeader = z.object({
  "x-idempotency-key": z.string().min(1).max(255),
});

returnRoutes.post(
  "/:id/returns",
  requireAuth,
  requireAnyPermission(["returns.write", "sales.write"]),
  zValidator("param", SaleIdParam, validationHook),
  zValidator("header", IdempotencyHeader, validationHook),
  zValidator("json", ReturnBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "returns", 60);

    const result = await processReturn(c.env, claims, id, body);
    // A replay is a success: the goods are back either way.
    return c.json(result, result.status === "APPLIED" ? 201 : 200);
  },
);

returnRoutes.get(
  "/:id/returns",
  requireAuth,
  requireAnyPermission(["returns.read", "sales.read"]),
  zValidator("param", SaleIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const returns = await listReturnsForSale(c.env, claims, id);
    return c.json({ returns }, 200);
  },
);

returnRoutes.get(
  "/:id/returns/:returnId",
  requireAuth,
  requireAnyPermission(["returns.read", "sales.read"]),
  zValidator("param", SaleIdParam.extend(ReturnIdParam.shape), validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { returnId } = c.req.valid("param");
    const ret = await getReturn(c.env, claims, returnId);
    return c.json({ return: ret }, 200);
  },
);
