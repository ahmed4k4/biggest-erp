import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import { hasAnyPermission, type Permission } from "./matrix";

/**
 * Permission middleware — the only place a route decides who may call it.
 *
 * Usage: `app.get("/v1/x", requireAuth, requirePermission("catalog.read"), handler)`.
 *
 * It reads the caller's roles from the verified JWT *and* re-reads them from the
 * database on token issue, so a role revoked mid-session takes effect at the
 * next refresh (15 minutes) rather than at the next login.
 */
export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const claims = c.get("claims");
    if (!claims) throw Errors.unauthorized();

    const roles = claims.app_metadata.roles ?? [];
    if (!hasAnyPermission(roles, permission)) {
      throw Errors.forbidden(`Missing permission: ${permission}`, permission);
    }

    await next();
  };
}
