import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import { verifyAccessToken } from "../auth/tokens";
import type { Claims } from "../db/client";

/**
 * Authentication middleware.
 *
 * Reads `Authorization: Bearer <jwt>`, verifies it, and puts the claims on the
 * context. It does NOT trust anything else the client sends: the company and
 * branch scope come from the signed token, never from a body or query parameter
 * (D-49).
 */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    throw Errors.unauthorized("Missing bearer token.");
  }

  const token = header.slice("Bearer ".length).trim();
  try {
    const payload = await verifyAccessToken(c.env, token);
    const meta = payload.app_metadata as Record<string, unknown>;
    const claims: Claims = {
      sub: payload.sub,
      app_metadata: {
        company_id: String(meta.company_id),
        user_id: String(meta.user_id),
        roles: Array.isArray(meta.roles) ? (meta.roles as string[]) : [],
        branch_ids: Array.isArray(meta.branch_ids) ? (meta.branch_ids as string[]) : [],
        ...(meta.branch_id ? { branch_id: String(meta.branch_id) } : {}),
        ...(meta.device_id ? { device_id: String(meta.device_id) } : {}),
        ...(typeof meta.is_owner === "boolean" ? { is_owner: meta.is_owner } : {}),
      },
    };
    c.set("claims", claims);
    c.set("jti", String(payload.jti ?? ""));
  } catch {
    // A single message for every failure: never tell an attacker whether the
    // signature, the issuer or the expiry was the problem.
    throw Errors.unauthorized("Invalid or expired token.");
  }

  await next();
};

/**
 * Device-only routes. A device token carries `device_id` in its metadata and a
 * single `DEVICE` role; a human token never does.
 */
export const requireDevice: MiddlewareHandler<AppEnv> = async (c, next) => {
  const claims = c.get("claims");
  if (!claims?.app_metadata.device_id) {
    throw Errors.forbidden("This endpoint requires a device token.");
  }
  await next();
};
