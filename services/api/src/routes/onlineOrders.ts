import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { requireAnyPermission } from "../rbac/middleware";
import { limitWrite } from "../middleware/rate-limit";
import { Errors } from "../lib/errors";
import {
  createOrderStaff,
  createOrderStorefront,
  getOrder,
  transitionOrder,
} from "../services/onlineOrders";

/**
 * Online orders (Phase 5 Part 2).
 *
 * Two kinds of caller share this router:
 *
 *   POST /                      — the PUBLIC storefront, authenticated by the
 *                                 `X-Storefront-Token` header instead of a JWT.
 *   everything else             — staff, authenticated by JWT and scoped to a branch.
 *
 * The public route is the only one in the API that has no `requireAuth`, and it is
 * deliberately narrow: it can only CREATE, never read or advance an order, so a
 * leaked token cannot be used to enumerate a tenant's orders.
 */
export const onlineOrderRoutes = new Hono<AppEnv>();

const OrderIdParam = z.object({ id: z.string().uuid() });

const Line = z.object({
  variant_id: z.string().uuid(),
  qty: z.number().int().positive(),
  unit_price: z.number().int().min(0),
});

const CreateBody = z.object({
  branch_id: z.string().uuid(),
  customer_id: z.string().uuid().nullish(),
  lines: z.array(Line).min(1).max(50),
  client_uuid: z.string().uuid(),
  /**
   * Accepted only so the database can REFUSE a mismatch. The tenant is taken from
   * the storefront token (or the staff JWT); this field never selects one.
   */
  company_id: z.string().uuid().optional(),
  /** Phase 6: how the customer gets the goods. Defaults to DELIVERY. */
  fulfillment_type: z.enum(["DELIVERY", "PICKUP"]).optional(),
  /** Required when `fulfillment_type` is PICKUP; the branch is checked against scope. */
  pickup_branch_id: z.string().uuid().nullish(),
});

const IdempotencyHeader = z.object({
  "x-idempotency-key": z.string().min(1).max(255),
});

const StorefrontHeader = z.object({
  "x-storefront-token": z.string().min(16),
});

const CancelBody = z.object({ reason: z.string().min(3).max(500) });
const ShipBody = z.object({ tracking_ref: z.string().max(120).optional() });

/* ───────────────────────── public: place an order ───────────────────────── */

onlineOrderRoutes.post(
  "/",
  // No requireAuth: the storefront token is the credential. The token is resolved
  // to a company inside the service, before any row is written.
  zValidator("header", StorefrontHeader, validationHook),
  zValidator("header", IdempotencyHeader, validationHook),
  zValidator("json", CreateBody, validationHook),
  async (c) => {
    const token = c.req.header("x-storefront-token")!;
    const body = c.req.valid("json");

    // The public path has no user id to key on, so the token's hash is the bucket.
    // 30/min is generous for a person and tight for a script.
    await limitWrite(c.env.RATELIMIT_KV, `storefront:${token.slice(0, 12)}`, "order", 30);

    const result = await createOrderStorefront(c.env, token, body);
    return c.json(result, 201);
  },
);

/* ─────────────────────────── staff: create ──────────────────────────────── */

onlineOrderRoutes.post(
  "/staff",
  requireAuth,
  requirePermission("orders.write"),
  zValidator("header", IdempotencyHeader, validationHook),
  zValidator("json", CreateBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const body = c.req.valid("json");
    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "order", 60);
    const result = await createOrderStaff(c.env, claims, body);
    return c.json(result, 201);
  },
);

/* ─────────────────────────── staff: read one ────────────────────────────── */

onlineOrderRoutes.get(
  "/:id",
  requireAuth,
  requirePermission("orders.read"),
  zValidator("param", OrderIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const order = await getOrder(c.env, claims, id);
    return c.json({ order }, 200);
  },
);

/* ─────────────────────────── staff: transitions ─────────────────────────── */

// Written out per transition rather than through a factory: Hono's typed
// `c.req.valid("json")` is inferred from the handlers in the channel, and a
// generic wrapper erases it to `never`. Three short handlers read better than a
// cast.
onlineOrderRoutes.post(
  "/:id/confirm",
  requireAuth,
  requirePermission("orders.write"),
  zValidator("param", OrderIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    return c.json(await transitionOrder(c.env, claims, id, "confirm"), 200);
  },
);

onlineOrderRoutes.post(
  "/:id/ship",
  requireAuth,
  requirePermission("orders.write"),
  zValidator("param", OrderIdParam, validationHook),
  zValidator("json", ShipBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const { tracking_ref } = c.req.valid("json");
    return c.json(await transitionOrder(c.env, claims, id, "ship", { tracking_ref }), 200);
  },
);

onlineOrderRoutes.post(
  "/:id/deliver",
  requireAuth,
  requirePermission("orders.write"),
  zValidator("param", OrderIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    return c.json(await transitionOrder(c.env, claims, id, "deliver"), 200);
  },
);

/** Phase 6: the customer collects. CONFIRMED -> PICKED_UP, stock moved once. */
onlineOrderRoutes.post(
  "/:id/pickup",
  requireAuth,
  requireAnyPermission(["orders.write", "sales.write"]),
  zValidator("param", OrderIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    return c.json(await transitionOrder(c.env, claims, id, "pickup"), 200);
  },
);

onlineOrderRoutes.post(
  "/:id/cancel",
  requireAuth,
  requirePermission("orders.write"),
  zValidator("param", OrderIdParam, validationHook),
  zValidator("json", CancelBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const { reason } = c.req.valid("json");
    const result = await transitionOrder(c.env, claims, id, "cancel", { reason });
    return c.json(result, 200);
  },
);

/* An explicit 404 for the bare root on GET: a storefront token holder must not be
 * able to list orders, and an unauthenticated GET must not look like a 500. */
onlineOrderRoutes.get("/", () => {
  throw Errors.forbidden("Listing online orders is not available.", "ORDER_FORBIDDEN");
});
