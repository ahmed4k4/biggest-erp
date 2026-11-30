import { Hono } from "hono";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";

/** Branch reads — spec §4.4. RLS limits a branch-scoped user to their branches. */

export const branchRoutes = new Hono<AppEnv>();

branchRoutes.get("/branches", requireAuth, requirePermission("catalog.read"), async (c) => {
  const rows = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
    SELECT id, code, name_ar, name_en, city_ar, city_en, phone, timezone, is_active, sort_order
      FROM branches
     WHERE deleted_at IS NULL
     ORDER BY sort_order, code
  `,
  );
  return c.json({ data: rows }, 200);
});

branchRoutes.get("/branches/:id", requireAuth, requirePermission("catalog.read"), async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.badRequest("Branch id must be a UUID.");

  const rows = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
    SELECT id, code, name_ar, name_en, city_ar, city_en, address_ar, address_en,
           phone, timezone, is_active, sort_order
      FROM branches
     WHERE id = ${id}::uuid AND deleted_at IS NULL
     LIMIT 1
  `,
  );

  if (rows.length === 0) throw Errors.notFound("Branch");

  const warehouses = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
    SELECT id, kind, code, name_ar, name_en, is_active
      FROM warehouses
     WHERE branch_id = ${id}::uuid AND deleted_at IS NULL
     ORDER BY code
  `,
  );

  return c.json({ ...rows[0], warehouses }, 200);
});
