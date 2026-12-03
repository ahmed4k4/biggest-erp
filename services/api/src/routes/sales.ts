import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { Errors } from "../lib/errors";
import { limitWrite } from "../middleware/rate-limit";
import {
  CreateSaleBody,
  CancelSaleBody,
  SaleIdParam,
  CreateTransferBody,
  TransferIdParam,
  ReceiveTransferBody,
  CancelTransferBody,
} from "../schemas/phase5";
import { cancelSale, createSale, getSale } from "../services/sales";
import {
  approveTransfer,
  cancelTransfer,
  createTransfer,
  getTransfer,
  prepareTransfer,
  receiveTransfer,
  shipTransfer,
} from "../services/transfers";

/**
 * Sales and transfers — the Phase-5 write endpoints.
 *
 * Every route declares `requireAuth` → `requirePermission` → a zod-validated
 * body. The handlers are deliberately thin: they read the claims, call **one**
 * service function, and shape the response. All the behaviour — scope checks,
 * idempotency, the state machine, the ledger — lives in `services/`, shared with
 * the sync path so there is exactly one implementation of each rule.
 *
 * Tenant is never read from the body. `company_id` and `branch_ids` come from the
 * verified JWT, and the services re-check every id in the body against them.
 */

export const salesRoutes = new Hono<AppEnv>();

salesRoutes.post(
  "/",
  requireAuth,
  requirePermission("sales.write"),
  zValidator("json", CreateSaleBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    // Per-cashier burst limit. A POS terminal ringing a queue can do 120/min;
    // beyond that is a runaway loop, not a busy shop.
    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "sales", 120);

    const detail = await createSale(c.env, claims, c.req.valid("json"));
    // ALREADY_APPLIED is a success — it carries the original sale.
    return c.json(detail, detail.status === "APPLIED" ? 201 : 200);
  },
);

salesRoutes.get(
  "/:id",
  requireAuth,
  requirePermission("sales.read"),
  zValidator("param", SaleIdParam, validationHook),
  async (c) => {
    const { id } = c.req.valid("param");
    return c.json(await getSale(c.env, c.get("claims"), id), 200);
  },
);

salesRoutes.post(
  "/:id/cancel",
  requireAuth,
  requirePermission("sales.write"),
  zValidator("param", SaleIdParam, validationHook),
  zValidator("json", CancelSaleBody, validationHook),
  async (c) => {
    const { id } = c.req.valid("param");
    const { reason } = c.req.valid("json");
    const result = await cancelSale(c.env, c.get("claims"), id, reason);
    return c.json(result, 200);
  },
);

export const transferRoutes = new Hono<AppEnv>();

/** The id in the path must be a uuid; a malformed one is a 400, not a 500. */
function paramId(c: { req: { param: (k: string) => string } }): string {
  const id = c.req.param("id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw Errors.badRequest("Transfer id must be a uuid.", "INVALID_INPUT_SYNTAX");
  }
  return id;
}

transferRoutes.post(
  "/",
  requireAuth,
  requirePermission("transfers.write"),
  zValidator("json", CreateTransferBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "transfers", 60);
    const detail = await createTransfer(c.env, claims, c.req.valid("json"));
    return c.json(detail, 201);
  },
);

transferRoutes.get("/:id", requireAuth, requirePermission("transfers.read"), async (c) =>
  c.json(await getTransfer(c.env, c.get("claims"), paramId(c)), 200),
);

transferRoutes.post("/:id/approve", requireAuth, requirePermission("transfers.write"), async (c) =>
  c.json(await approveTransfer(c.env, c.get("claims"), paramId(c)), 200),
);

transferRoutes.post("/:id/prepare", requireAuth, requirePermission("transfers.write"), async (c) =>
  c.json(await prepareTransfer(c.env, c.get("claims"), paramId(c)), 200),
);

transferRoutes.post("/:id/ship", requireAuth, requirePermission("transfers.write"), async (c) =>
  c.json(await shipTransfer(c.env, c.get("claims"), paramId(c)), 200),
);

transferRoutes.post(
  "/:id/receive",
  requireAuth,
  requirePermission("transfers.write"),
  zValidator("param", TransferIdParam, validationHook),
  zValidator("json", ReceiveTransferBody, validationHook),
  async (c) => {
    const { id } = c.req.valid("param");
    const { lines } = c.req.valid("json");
    return c.json(await receiveTransfer(c.env, c.get("claims"), id, lines), 200);
  },
);

transferRoutes.post(
  "/:id/cancel",
  requireAuth,
  requirePermission("transfers.write"),
  zValidator("param", TransferIdParam, validationHook),
  zValidator("json", CancelTransferBody, validationHook),
  async (c) => {
    const { id } = c.req.valid("param");
    const { reason } = c.req.valid("json");
    return c.json(await cancelTransfer(c.env, c.get("claims"), id, reason), 200);
  },
);
