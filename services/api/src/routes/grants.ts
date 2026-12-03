import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import { GrantApproveBody, GrantListQuery, GrantRejectBody, GrantRequestBody } from "../schemas";
import { hasAnyPermission } from "../rbac/matrix";

/**
 * Permission grants — spec §4.10, D-55.
 *
 *   PENDING → APPROVED → USED
 *        ↘ REJECTED     ↘ EXPIRED (clock or uses)
 *
 * The transitions are enforced in SQL, not in this file: `use` is a single
 * `UPDATE … WHERE … RETURNING` under `FOR UPDATE`, so two concurrent calls
 * cannot both consume the last use.
 */

export const grantRoutes = new Hono<AppEnv>();

/** Approve/reject is SYS_SUPER_ADMIN only — not merely "manage grants". */
function assertSuperAdmin(roles: readonly string[]): void {
  if (!roles.includes("SYS_SUPER_ADMIN")) {
    throw Errors.forbidden("Only the system owner may approve or reject grants.", "grants.approve");
  }
}

/**
 * Expire stale rows before reading, so a caller never sees a grant that is
 * "APPROVED" but whose clock ran out (spec §5: auto-transition on read).
 */
async function expireStale(sql: Parameters<Parameters<typeof withRole>[2]>[0]): Promise<void> {
  await sql`
    UPDATE permission_grants
       SET status = 'EXPIRED'
     WHERE status = 'APPROVED'
       AND expires_at <= now()
  `;
}

grantRoutes.post(
  "/request",
  requireAuth,
  requirePermission("grants.request"),
  zValidator("json", GrantRequestBody, validationHook),
  async (c) => {
    const { feature, scope, reason } = c.req.valid("json");
    const claims = c.get("claims");
    const userId = claims.app_metadata.user_id;

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      INSERT INTO permission_grants
        (company_id, feature, scope, status, uses_remaining, expires_at, requested_by, reason)
      VALUES (
        ${claims.app_metadata.company_id}::uuid,
        ${feature},
        ${JSON.stringify(scope)}::jsonb,
        'PENDING',
        1,
        now() + interval '24 hours',
        ${userId}::uuid,
        ${reason}
      )
      RETURNING id, feature, scope, status, uses_remaining, expires_at, created_at
    `,
    );

    return c.json(rows[0], 201);
  },
);

grantRoutes.get(
  "/",
  requireAuth,
  requirePermission("grants.read_own"),
  zValidator("query", GrantListQuery, validationHook),
  async (c) => {
    const { status, limit } = c.req.valid("query");
    const claims = c.get("claims");
    const roles = claims.app_metadata.roles;
    const seesAll = hasAnyPermission(roles, "grants.read_all");

    return withRole(c.env, claims, async (sql) => {
      await expireStale(sql);

      const rows = seesAll
        ? await sql`
            SELECT g.*, u.full_name_ar AS requested_by_name
              FROM permission_grants g
              LEFT JOIN users u ON u.id = g.requested_by
             WHERE (${status ?? null}::text IS NULL OR g.status::text = ${status ?? null})
             ORDER BY g.created_at DESC
             LIMIT ${limit}
          `
        : await sql`
            SELECT g.*, u.full_name_ar AS requested_by_name
              FROM permission_grants g
              LEFT JOIN users u ON u.id = g.requested_by
             WHERE g.requested_by = ${claims.app_metadata.user_id}::uuid
               AND (${status ?? null}::text IS NULL OR g.status::text = ${status ?? null})
             ORDER BY g.created_at DESC
             LIMIT ${limit}
          `;

      return c.json({ data: rows }, 200);
    });
  },
);

grantRoutes.post(
  "/:id/approve",
  requireAuth,
  requirePermission("grants.approve"),
  zValidator("json", GrantApproveBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    assertSuperAdmin(claims.app_metadata.roles);

    const id = c.req.param("id");
    const { expires_in_minutes, uses } = c.req.valid("json");

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      UPDATE permission_grants
         SET status = 'APPROVED',
             approved_by = ${claims.app_metadata.user_id}::uuid,
             approved_at = now(),
             expires_at = now() + make_interval(mins => ${expires_in_minutes}),
             uses_remaining = ${uses}
       WHERE id = ${id}::uuid
         AND status = 'PENDING'
      RETURNING id, feature, status, uses_remaining, expires_at, approved_at
    `,
    );

    if (rows.length === 0) {
      throw Errors.conflict("Grant not found, or not in PENDING state.", "GRANT_NOT_PENDING");
    }
    return c.json(rows[0], 200);
  },
);

grantRoutes.post(
  "/:id/reject",
  requireAuth,
  requirePermission("grants.approve"),
  zValidator("json", GrantRejectBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    assertSuperAdmin(claims.app_metadata.roles);

    const id = c.req.param("id");
    const { reason } = c.req.valid("json");

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      UPDATE permission_grants
         SET status = 'REJECTED',
             approved_by = ${claims.app_metadata.user_id}::uuid,
             approved_at = now(),
             reason = ${reason}
       WHERE id = ${id}::uuid
         AND status = 'PENDING'
      RETURNING id, status
    `,
    );

    if (rows.length === 0) {
      throw Errors.conflict("Grant not found, or not in PENDING state.", "GRANT_NOT_PENDING");
    }
    return c.json(rows[0], 200);
  },
);

grantRoutes.post("/:id/use", requireAuth, requirePermission("grants.read_own"), async (c) => {
  const claims = c.get("claims");
  const id = c.req.param("id");

  const result = await withRole(c.env, claims, async (sql) => {
    // One statement: lock the row, decide, and decrement atomically. Two
    // concurrent callers serialise here and the second sees uses_remaining = 0.
    const rows = await sql`
      WITH locked AS (
        SELECT id, uses_remaining, expires_at, status
          FROM permission_grants
         WHERE id = ${id}::uuid
           AND requested_by = ${claims.app_metadata.user_id}::uuid
         FOR UPDATE
      )
      UPDATE permission_grants g
         SET status = CASE
               WHEN locked.expires_at <= now() THEN 'EXPIRED'::grant_status
               WHEN locked.status = 'EXPIRED' THEN 'EXPIRED'::grant_status
               WHEN locked.uses_remaining <= 1 THEN 'USED'::grant_status
               ELSE 'APPROVED'::grant_status
             END,
             uses_remaining = greatest(locked.uses_remaining - 1, 0)
        FROM locked
       WHERE g.id = locked.id
      RETURNING g.id, g.status, g.uses_remaining, g.expires_at
    `;

    return rows[0] ?? null;
  });

  if (!result) throw Errors.notFound("Grant");

  // The consumed grant is USED or EXPIRED: the action it authorised is done.
  const terminal = result.status === "USED" || result.status === "EXPIRED";
  return c.json({ ...result, consumed: terminal }, 200);
});

/**
 * Used by the settings endpoint: does this caller hold an ACTIVE grant for
 * `feature`, and is it redeemable right now?
 */
export async function findActiveGrant(
  sql: Parameters<Parameters<typeof withRole>[2]>[0],
  userId: string,
  feature: string,
): Promise<{ id: string } | null> {
  const rows = await sql<{ id: string }[]>`
    SELECT id FROM permission_grants
     WHERE requested_by = ${userId}::uuid
       AND feature = ${feature}
       AND status = 'APPROVED'
       AND uses_remaining > 0
       AND expires_at > now()
     ORDER BY expires_at
     LIMIT 1
  `;
  return rows[0] ?? null;
}
