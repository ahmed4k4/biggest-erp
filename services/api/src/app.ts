import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppEnv } from "./types";
import { corsOrigins, parseOrPass } from "./env";
import { requestId } from "./middleware/request-id";
import { requestLogger } from "./middleware/logging";
import { rateLimit } from "./middleware/rate-limit";
import { idempotency, readBody } from "./middleware/idempotency";
import { onError, notFound } from "./middleware/errors";
import { authRoutes } from "./auth/routes";
import { cashboxRoutes } from "./routes/cashbox";
import { attendanceRoutes } from "./routes/attendance";
import { onlineOrderRoutes } from "./routes/onlineOrders";
import { returnRoutes } from "./routes/returns";
import { storefrontRoutes } from "./routes/storefront";
import { reportRoutes } from "./routes/reports";
import { catalogRoutes } from "./routes/catalog";
import { branchRoutes } from "./routes/branches";
import { customerRoutes } from "./routes/customers";
import { deviceRoutes } from "./routes/devices";
import { grantRoutes } from "./routes/grants";
import { settingRoutes } from "./routes/settings";
import { syncRoutes } from "./routes/sync";
import { salesRoutes, transferRoutes } from "./routes/sales";
import { logger } from "./lib/logger";

/**
 * The API.
 *
 * Middleware order is deliberate and the order *is* the security model:
 *
 *   1. requestId      — before anything can fail, so every log line has one
 *   2. CORS           — a preflight must succeed before auth is considered
 *   3. rateLimit      — cheap, and before any database work
 *   4. readBody       — captures the body once, for the idempotency hash
 *   5. routes         — each declares requireAuth → requirePermission → handler
 *   6. idempotency    — wraps the handler and caches its response
 *
 * Everything is under `/v1`; there is no unversioned endpoint.
 */
export function createApp() {
  const app = new Hono<AppEnv>();

  app.onError(onError);
  app.notFound(notFound);

  app.use("*", requestId);
  app.use("*", requestLogger);

  app.use("*", async (c, next) => {
    // In production `c.env` is the raw binding bag; under the test harness it is
    // already a validated `Env`. `parseOrPass` handles both without a cast.
    const env = parseOrPass(c.env);
    const origins = corsOrigins(env);
    const middleware = cors({
      origin: (origin) => (origins.includes(origin) || origins.includes("*") ? origin : null),
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "X-Idempotency-Key",
        "X-Request-Id",
        "X-Storefront-Token",
      ],
      exposeHeaders: ["X-Request-Id", "Idempotent-Replayed", "Retry-After"],
      credentials: true,
      maxAge: 600,
    });
    return middleware(c, next);
  });

  app.use("/v1/*", rateLimit);
  app.use("/v1/*", readBody);
  app.use("/v1/*", idempotency);

  app.get("/health", (c) =>
    c.json({ status: "ok", service: "biggest-api", version: "1", time: new Date().toISOString() }),
  );

  app.route("/v1/auth", authRoutes);
  app.route("/v1", catalogRoutes);
  app.route("/v1", branchRoutes);
  app.route("/v1", customerRoutes);
  app.route("/v1/grants", grantRoutes);
  app.route("/v1/devices", deviceRoutes);
  app.route("/v1/sync", syncRoutes);
  app.route("/v1/sales", salesRoutes);
  app.route("/v1/transfers", transferRoutes);
  app.route("/v1/settings", settingRoutes);
app.route("/v1/cashbox-sessions", cashboxRoutes);
app.route("/v1/attendance", attendanceRoutes);
app.route("/v1/online-orders", onlineOrderRoutes);
app.route("/v1/sales", returnRoutes);
app.route("/v1/storefront", storefrontRoutes);
app.route("/v1/reports", reportRoutes);

  if (process.env.NODE_ENV === "test" || process.env.API_LOG_LEVEL === "error") {
    logger.info("api.app_created", { version: "1" });
  }

  return app;
}
