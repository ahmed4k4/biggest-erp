import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole, type Claims } from "../db/client";
import { Errors } from "../lib/errors";
import { DeviceRegisterBody } from "../schemas";
import { newDeviceToken, hashToken, signAccessToken } from "../auth/tokens";

/**
 * Device management — spec §5, §6.
 *
 * A device is a machine token, not a user. Registration returns the token
 * exactly once; only its SHA-256 is stored, so a stolen dump cannot be used to
 * impersonate a branch agent (D-48).
 */

export const deviceRoutes = new Hono<AppEnv>();

deviceRoutes.post(
  "/register",
  requireAuth,
  requirePermission("devices.register"),
  zValidator("json", DeviceRegisterBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { branch_id, kind, label, fingerprint } = c.req.valid("json");

    const token = newDeviceToken();
    const tokenHash = await hashToken(token);

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      INSERT INTO devices (company_id, branch_id, kind, token_hash, label, fingerprint, status)
      VALUES (
        ${claims.app_metadata.company_id}::uuid,
        ${branch_id ?? null}::uuid,
        ${kind},
        ${tokenHash},
        ${label},
        ${fingerprint ?? null},
        'ACTIVE'
      )
      RETURNING id, branch_id, kind, label, status, created_at
    `,
    );

    // Returned once. There is no endpoint that returns it again.
    return c.json(
      { ...rows[0], token, token_notice: "Store this token; it cannot be retrieved again." },
      201,
    );
  },
);

deviceRoutes.get("/", requireAuth, requirePermission("devices.read"), async (c) => {
  const rows = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
    SELECT d.id, d.branch_id, b.code AS branch_code, d.kind, d.label, d.status,
           d.last_seen_at, d.created_at
      FROM devices d
      LEFT JOIN branches b ON b.id = d.branch_id
     WHERE d.company_id = ${c.get("claims").app_metadata.company_id}::uuid
     ORDER BY d.created_at DESC
  `,
  );
  return c.json({ data: rows }, 200);
});

deviceRoutes.post("/:id/disable", requireAuth, requirePermission("devices.disable"), async (c) => {
  const claims = c.get("claims");
  const id = c.req.param("id");

  const rows = await withRole(
    c.env,
    claims,
    (sql) => sql`
      UPDATE devices SET status = 'DISABLED'
       WHERE id = ${id}::uuid
      RETURNING id, status
    `,
  );

  if (rows.length === 0) throw Errors.notFound("Device");
  return c.json(rows[0], 200);
});

/**
 * Issue a device access token.
 *
 * A DEVICE principal has no user row, so this is the one place that mints a
 * token without a login: an admin presents their own token, and the device
 * exchange returns a device-scoped JWT (30 d, `DEVICE` role, its branch scope).
 */
deviceRoutes.post("/:id/token", requireAuth, requirePermission("devices.register"), async (c) => {
  const claims = c.get("claims");
  const id = c.req.param("id");

  const device = await withRole(c.env, claims, async (sql) => {
    const rows = await sql<
      { id: string; company_id: string; branch_id: string | null; status: string }[]
    >`
      SELECT id, company_id, branch_id, status FROM devices WHERE id = ${id}::uuid LIMIT 1
    `;
    return rows[0] ?? null;
  });

  if (!device) throw Errors.notFound("Device");
  if (device.status !== "ACTIVE") throw Errors.forbidden("Device is disabled.");

  const deviceClaims: Claims = {
    sub: device.id,
    app_metadata: {
      company_id: device.company_id,
      user_id: device.id,
      roles: ["DEVICE"],
      branch_ids: device.branch_id ? [device.branch_id] : [],
      branch_id: device.branch_id ?? undefined,
      device_id: device.id,
    },
  };

  const accessToken = await signAccessToken(c.env, deviceClaims);
  return c.json({ access_token: accessToken, token_type: "Bearer", expires_in: 15 * 60 }, 200);
});
