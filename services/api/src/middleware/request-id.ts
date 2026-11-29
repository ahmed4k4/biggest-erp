import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";

/**
 * Request id — accepts an inbound `X-Request-Id` (so a gateway can correlate) or
 * mints one, and echoes it on the response.
 */
export const requestId: MiddlewareHandler<AppEnv> = async (c, next) => {
  const inbound = c.req.header("X-Request-Id");
  const id = inbound && /^[\w-]{8,64}$/.test(inbound) ? inbound : crypto.randomUUID();
  c.set("requestId", id);
  c.set("startedAt", Date.now());
  c.header("X-Request-Id", id);
  await next();
};
