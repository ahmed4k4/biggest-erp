import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { logger } from "../lib/logger";

/**
 * One structured log line per request, emitted *after* the response so
 * `status` and `duration_ms` are real (D-52).
 */
export const requestLogger: MiddlewareHandler<AppEnv> = async (c, next) => {
  const started = c.get("startedAt") ?? Date.now();

  await next();

  const claims = c.get("claims");
  logger.info("request", {
    request_id: c.get("requestId"),
    method: c.req.method,
    route: new URL(c.req.url).pathname,
    status: c.res.status,
    duration_ms: Date.now() - started,
    user_id: claims?.app_metadata.user_id ?? undefined,
    device_id: claims?.app_metadata.device_id ?? undefined,
    company_id: claims?.app_metadata.company_id ?? undefined,
  });
};
