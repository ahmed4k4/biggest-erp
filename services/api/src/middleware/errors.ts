import type { ErrorHandler, NotFoundHandler } from "hono";
import type { AppEnv } from "../types";
import { ApiError, problem } from "../lib/errors";
import { logger } from "../lib/logger";

/**
 * Central error handling — RFC 7807 for everything (D-52).
 *
 * The mapping from Postgres SQLSTATE is the part that matters: a unique
 * violation must be a 409 the client can act on, not a 500.
 */

/** Postgres error shape as postgres.js surfaces it. */
interface PgError {
  code?: string;
  message?: string;
  constraint_name?: string;
  detail?: string;
}

export function mapPgError(error: PgError, instance: string) {
  switch (error.code) {
    case "23505":
      return problem(
        409,
        "UNIQUE_VIOLATION",
        `A record with this value already exists${error.constraint_name ? ` (${error.constraint_name})` : ""}.`,
        instance,
      );
    case "23503":
      return problem(
        422,
        "FOREIGN_KEY_VIOLATION",
        "A referenced record does not exist, or is still in use.",
        instance,
      );
    case "23514":
      // Our own invariants raise with ERRCODE check_violation; the message is the
      // domain code, e.g. INSUFFICIENT_STOCK:<variant>:<shortfall>.
      return problem(
        400,
        (error.message ?? "CHECK_VIOLATION").split(":")[0] ?? "CHECK_VIOLATION",
        error.message ?? "A business rule rejected this change.",
        instance,
      );
    case "22P02":
      return problem(400, "INVALID_INPUT_SYNTAX", "A value could not be parsed.", instance);
    case "P0001":
      // Our domain triggers raise with `RAISE EXCEPTION USING ERRCODE='P0001'`;
      // the message is the domain code (e.g. ATTENDANCE_DOUBLE_IN).
      return problem(
        400,
        (error.message ?? "RULE_VIOLATION").split(":")[0] ?? "RULE_VIOLATION",
        error.message ?? "A business rule rejected this change.",
        instance,
      );
    case "42P01":
    case "42703":
      return problem(500, "SCHEMA_MISMATCH", "The service and the database disagree.", instance);
    case "28000":
      return problem(500, "ROLE_MISCONFIGURED", "Database role is misconfigured.", instance);
    default:
      return null;
  }
}

export const onError: ErrorHandler<AppEnv> = (err, c) => {
  const instance = new URL(c.req.url).pathname;
  const requestId = c.get("requestId") ?? "";
  const claims = c.get("claims");

  if (err instanceof ApiError) {
    // 4xx is a client problem: log at info, no stack.
    logger.info("request.rejected", {
      request_id: requestId,
      route: `${c.req.method} ${instance}`,
      status: err.status,
      code: err.code,
      user_id: claims?.app_metadata.user_id ?? null,
    });
    return c.json(err.toProblem(instance), err.status as 400) as never;
  }

  const mapped = mapPgError(err as PgError, instance);
  if (mapped) {
    logger.warn("request.db_error", {
      request_id: requestId,
      route: `${c.req.method} ${instance}`,
      status: mapped.status,
      code: mapped.code,
      sqlstate: (err as PgError).code,
    });
    return c.json(mapped, mapped.status as 400) as never;
  }

  // Anything else is a 500: log everything, leak nothing.
  logger.error("request.unhandled", {
    request_id: requestId,
    route: `${c.req.method} ${instance}`,
    user_id: claims?.app_metadata.user_id ?? null,
    error: err instanceof Error ? err.message : String(err),
    name: err instanceof Error ? err.name : undefined,
    stack: err instanceof Error ? err.stack : undefined,
  });

  return c.json(
    problem(
      500,
      "INTERNAL_ERROR",
      "An unexpected error occurred. Quote the request id.",
      instance,
      process.env.NODE_ENV === "test" || process.env.API_EXPOSE_ERRORS === "1"
        ? { errors: [{ path: "debug", message: err instanceof Error ? err.message : String(err) }] }
        : {},
    ),
    500,
  ) as never;
};

export const notFound: NotFoundHandler<AppEnv> = (c) =>
  c.json(
    problem(
      404,
      "ROUTE_NOT_FOUND",
      `No route for ${c.req.method} ${new URL(c.req.url).pathname}.`,
      new URL(c.req.url).pathname,
    ),
    404,
  ) as never;
