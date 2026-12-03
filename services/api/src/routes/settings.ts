import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import { SettingVersionBody } from "../schemas";
import { SETTING_READ_LEVELS, type Role } from "../rbac/matrix";
import { findActiveGrant } from "./grants";

/**
 * Settings — spec §4.10, D-55.
 *
 * Three control axes, all enforced here:
 *   - visibility: a key's `level` decides which roles may read it
 *   - write:      OWNER_ONLY needs a SYS_SUPER_ADMIN, or an ACTIVE grant
 *   - history:    versions are append-only; the endpoint only ever inserts
 */

export const settingRoutes = new Hono<AppEnv>();

/** The levels a caller may see, unioned across their roles. */
function visibleLevels(roles: readonly string[]): string[] {
  const out = new Set<string>();
  for (const role of roles) {
    for (const level of SETTING_READ_LEVELS[role as Role] ?? []) out.add(level);
  }
  return [...out];
}

settingRoutes.get("/", requireAuth, requirePermission("settings.read"), async (c) => {
  const claims = c.get("claims");
  const levels = visibleLevels(claims.app_metadata.roles);

  const rows = await withRole(
    c.env,
    claims,
    (sql) => sql`
    SELECT r.key, r.label_ar, r.label_en, r.description_ar, r.description_en,
           r.level, r.value_type, r.group_key, r.sort_order,
           v.version AS current_version,
           v.payload AS current_value,
           v.effective_at
      FROM settings_registry r
      LEFT JOIN LATERAL (
        SELECT version, payload, effective_at
          FROM settings_versions s
         WHERE s.registry_key = r.key
           AND s.effective_at <= now()
         ORDER BY s.version DESC
         LIMIT 1
      ) v ON true
     WHERE r.level::text = ANY (${levels}::text[])
     ORDER BY r.group_key, r.sort_order, r.key
  `,
  );

  return c.json({ data: rows }, 200);
});

settingRoutes.get("/:key/versions", requireAuth, requirePermission("settings.read"), async (c) => {
  const claims = c.get("claims");
  const key = c.req.param("key");
  const levels = visibleLevels(claims.app_metadata.roles);

  const meta = await withRole(
    c.env,
    claims,
    (sql) => sql<{ level: string }[]>`
    SELECT level::text AS level FROM settings_registry WHERE key = ${key} LIMIT 1
  `,
  );
  const setting = meta[0];
  if (!setting) throw Errors.notFound("Setting");
  if (!levels.includes(setting.level)) {
    throw Errors.forbidden(`Setting "${key}" is not visible to your role.`, "settings.read");
  }

  const rows = await withRole(
    c.env,
    claims,
    (sql) => sql`
    SELECT id, version, payload, effective_at, created_by, created_at
      FROM settings_versions
     WHERE registry_key = ${key}
     ORDER BY version DESC
  `,
  );

  return c.json({ key, data: rows }, 200);
});

settingRoutes.post(
  "/:key/versions",
  requireAuth,
  requirePermission("settings.write"),
  zValidator("json", SettingVersionBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const roles = claims.app_metadata.roles;
    const key = c.req.param("key");
    const { payload } = c.req.valid("json");

    const meta = await withRole(
      c.env,
      claims,
      (sql) => sql<{ level: string; value_type: string }[]>`
      SELECT level::text AS level, value_type::text AS value_type
        FROM settings_registry WHERE key = ${key} LIMIT 1
    `,
    );
    const setting = meta[0];
    if (!setting) throw Errors.notFound("Setting");
    const level = setting.level;

    const isSuperAdmin = roles.includes("SYS_SUPER_ADMIN");

    // OWNER_ONLY: owner, or a live grant for exactly this setting.
    if (level === "OWNER_ONLY" && !isSuperAdmin) {
      const grant = await withRole(c.env, claims, (sql) =>
        findActiveGrant(sql, claims.app_metadata.user_id, `settings.${key}`),
      );
      if (!grant) {
        throw Errors.forbidden(
          `"${key}" is owner-only; a grant of settings.${key} is required.`,
          "settings.owner_only",
        );
      }
      // Consume the grant: one setting change per grant.
      await withRole(
        c.env,
        claims,
        (sql) => sql`
        UPDATE permission_grants
           SET uses_remaining = uses_remaining - 1,
               status = CASE WHEN uses_remaining <= 1 THEN 'USED'::grant_status ELSE 'APPROVED'::grant_status END
         WHERE id = ${grant.id}::uuid
      `,
      );
    }

    // NEEDS_GRANT: an owner needs nothing; anyone else needs a live grant.
    if (level === "NEEDS_GRANT" && !isSuperAdmin) {
      const grant = await withRole(c.env, claims, (sql) =>
        findActiveGrant(sql, claims.app_metadata.user_id, `settings.${key}`),
      );
      if (!grant) {
        throw Errors.forbidden(
          `"${key}" requires a grant of settings.${key}.`,
          "settings.needs_grant",
        );
      }
    }

    const created = await withRole(c.env, claims, async (sql) => {
      const next = await sql<{ version: number }[]>`
        SELECT coalesce(max(version), 0) + 1 AS version
          FROM settings_versions WHERE registry_key = ${key}
      `;
      const nextVersion = next[0]?.version ?? 1;
      const rows = await sql`
        INSERT INTO settings_versions (company_id, registry_key, version, payload, created_by)
        VALUES (
          ${claims.app_metadata.company_id}::uuid,
          ${key},
          ${nextVersion},
          ${JSON.stringify(payload)}::jsonb,
          ${claims.app_metadata.user_id}::uuid
        )
        RETURNING id, version, payload, effective_at
      `;
      return rows[0];
    });

    return c.json({ key, ...created }, 201);
  },
);
