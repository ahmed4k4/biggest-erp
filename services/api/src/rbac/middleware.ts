import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import { withRole } from "../db/client";
import { hasAnyPermission, type Permission, type Role } from "./matrix";

/**
 * Permission middleware — the only place a route decides who may call it.
 *
 * Usage: `app.get("/v1/x", requireAuth, requirePermission("catalog.read"), handler)`.
 *
 * ## Roles come from the database, not from the token
 *
 * A JWT is a *snapshot*: whatever roles the user held when it was minted. Trusting
 * it means a demoted or suspended employee keeps their access until the token
 * expires, and a fired cashier keeps it for a full 15 minutes. Worse, the token
 * is the attacker's copy — anything read solely from it is only as trustworthy as
 * the claim, and the claim is what a privilege-escalation bug would rewrite.
 *
 * So this middleware re-reads `user_roles` *through RLS*, as the caller, and
 * intersects it with the token's role list:
 *
 *   effective = token roles ∩ database roles
 *
 * The intersection (not the union) is what makes both halves load-bearing: a
 * stolen token cannot grant a role the user never had, and a revoked role stops
 * working on the very next request rather than at the next refresh.
 *
 * The query is cached per request in a context variable, so a route with several
 * `requirePermission` layers pays for it once.
 */

/** Context key holding the resolved roles for this request. */
const RESOLVED_ROLES = "effectiveRoles";

type RolesContext = { [RESOLVED_ROLES]?: string[] };

/**
 * Load the caller's live roles.
 *
 * `user_roles` is readable by the user themselves under RLS, so `withRole` is
 * correct here and no privileged connection is needed. A device token has no
 * `user_roles` rows by construction (`app_metadata.user_id` is the device id),
 * so it resolves to `["DEVICE"]` from the token alone — devices have no roles to
 * revoke.
 */
async function loadRoles(c: Parameters<MiddlewareHandler<AppEnv>>[0]): Promise<string[]> {
  const cached = (c as unknown as RolesContext)[RESOLVED_ROLES];
  if (cached) return cached;

  const claims = c.get("claims");
  const tokenRoles = claims.app_metadata.roles ?? [];

  if (tokenRoles.includes("DEVICE")) {
    (c as unknown as RolesContext)[RESOLVED_ROLES] = ["DEVICE"];
    return ["DEVICE"];
  }

  // `user_roles` is an append-only grant log: a row exists ⇒ the user holds it.
  // (There is no `revoked_at` column; revocation deletes or supersedes the row,
  // and the RLS policy on `user_roles` makes a deleted grant invisible immediately.)
  const rows = await withRole(
    c.env,
    claims,
    (sql) => sql<{ role_code: string }[]>`
      SELECT role_code FROM user_roles
       WHERE user_id = ${claims.app_metadata.user_id}::uuid
    `,
  );

  const dbRoles = new Set(rows.map((r) => r.role_code));
  const effective = tokenRoles.filter((role) => dbRoles.has(role));
  (c as unknown as RolesContext)[RESOLVED_ROLES] = effective;
  return effective;
}

/** For tests and `/me`: the roles actually in force for this request. */
export async function effectiveRoles(
  c: Parameters<MiddlewareHandler<AppEnv>>[0],
): Promise<string[]> {
  return loadRoles(c);
}

export function requirePermission(permission: Permission): MiddlewareHandler<AppEnv> {
  return requireAnyPermission([permission]);
}

/**
 * Admit a role holding ANY one of `permissions`.
 *
 * Needed where the matrix is deliberately disjoint across roles: a BRANCH_MANAGER
 * holds `attendance.write_own_branch` without `attendance.write_own`, and a CASHIER
 * the reverse, because the two describe different powers rather than a ranking.
 * Gating such a route on one of them would silently shut the other role out; the
 * specific rule (whose row, which day) is then decided by the service/function.
 *
 * `missing` names the full set so a 403 still says what was required.
 */
export function requireAnyPermission(
  permissions: readonly Permission[],
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const claims = c.get("claims");
    if (!claims) throw Errors.unauthorized();

    const roles = (await loadRoles(c)) as Role[];
    if (!permissions.some((p) => hasAnyPermission(roles, p))) {
      // 403 with the machine-readable code, and the required permission(s) named
      // twice on purpose: `missing` for programmatic use, `errors[0]` for a
      // client that only renders problem `errors`.
      const label = permissions.join(" | ");
      throw Errors.forbidden(`Missing permission: ${label}`, "PERMISSION_DENIED", {
        missing: label,
        errors: [{ path: "permission", message: label }],
      });
    }

    await next();
  };
}
