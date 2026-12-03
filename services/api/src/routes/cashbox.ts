import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { limitWrite } from "../middleware/rate-limit";
import { closeCashbox, cashboxReport } from "../services/cashbox";

/**
 * Cashbox — the Phase-5 Part-2 close endpoint.
 *
 * One route, one service call. The arithmetic and the row lock are Phase 3's
 * (`fn_cashbox_expected_balance`, `close_cashbox_session`); the authorisation and
 * the zero-difference policy are `fn_close_cashbox` in migration 0022.
 */
export const cashboxRoutes = new Hono<AppEnv>();

const SessionIdParam = z.object({ id: z.string().uuid() });

const CloseBody = z.object({
  /**
   * What the cashier actually counted. `int()` and non-negative: a till cannot
   * hold a negative amount of cash, and a fractional one is a data-entry bug.
   */
  counted_balance: z.number().int().min(0),
  /**
   * Required for the same reason every other write requires it (D-53): a POS that
   * retries after a dropped response must not close the session twice.
   */
  client_uuid: z.string().uuid(),
});

const IdempotencyHeader = z.object({
  "x-idempotency-key": z.string().min(1).max(255),
});

cashboxRoutes.post(
  "/:id/close",
  requireAuth,
  requirePermission("cashbox.write"),
  zValidator("param", SessionIdParam, validationHook),
  zValidator("header", IdempotencyHeader, validationHook),
  zValidator("json", CloseBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    // The same burst budget as a sale: a manager closing the till is a handful of
    // requests a day, so anything above this is a loop.
    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "cashbox", 30);

    const result = await closeCashbox(c.env, claims, id, body.counted_balance);

    // A replay returns the ORIGINAL close, as a success — not a 409. For the
    // device the two outcomes are identical: the session is closed, with these
    // numbers. Mirrors the sales route (ALREADY_APPLIED is a 200).
    return c.json(result, result.status === "CLOSED" ? 200 : 200);
  },
);

/**
 * GET /v1/cashbox-sessions/:id/report
 *
 * One round trip for the whole till summary (see `fn_cashbox_report`). Read-only:
 * no idempotency key, no rate budget beyond the global one.
 */
cashboxRoutes.get(
  "/:id/report",
  requireAuth,
  requirePermission("cashbox.read"),
  zValidator("param", SessionIdParam, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    return c.json(await cashboxReport(c.env, claims, id), 200);
  },
);
