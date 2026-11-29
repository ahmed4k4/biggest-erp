import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import { CustomerSearchQuery } from "../schemas";

/**
 * Customer reads — spec §4.11.
 *
 * `q` matches the phone (including a suffix — a cashier types the last four
 * digits) or the name. Privacy: a cashier sees the masked phone, which the
 * Phase-3 `customers` policies do not do on their own, so the masking is done
 * here from the caller's role (D-54).
 */

export const customerRoutes = new Hono<AppEnv>();

/** Keep only the last four digits visible for non-admin roles (spec §4.11). */
function maskPhone(phone: string): string {
  if (phone.length <= 4) return phone;
  return `${"*".repeat(phone.length - 4)}${phone.slice(-4)}`;
}

function canSeeFullPhone(roles: readonly string[]): boolean {
  return roles.some((r) =>
    ["SYS_SUPER_ADMIN", "SYS_ADMIN", "ACCOUNTANT", "BRANCH_MANAGER"].includes(r),
  );
}

customerRoutes.get(
  "/customers",
  requireAuth,
  requirePermission("customers.read"),
  zValidator("query", CustomerSearchQuery, validationHook),
  async (c) => {
    const { q, limit, offset } = c.req.valid("query");
    const claims = c.get("claims");
    const full = canSeeFullPhone(claims.app_metadata.roles);

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      SELECT id, phone, phone_raw, full_name_ar, full_name_en, duplicate_of, is_active, created_at
        FROM customers
       WHERE deleted_at IS NULL
         AND (${q ?? null}::text IS NULL
              OR phone ILIKE '%' || ${q ?? null} || '%'
              OR full_name_ar ILIKE '%' || ${q ?? null} || '%'
              OR full_name_en ILIKE '%' || ${q ?? null} || '%')
       ORDER BY created_at DESC
       LIMIT ${limit} OFFSET ${offset}
    `,
    );

    const data = rows.map((row) => ({
      ...row,
      phone: full ? row.phone : maskPhone(String(row.phone)),
      phone_raw: full ? row.phone_raw : undefined,
    }));

    return c.json({ data, pagination: { limit, offset, count: data.length } }, 200);
  },
);

customerRoutes.get(
  "/customers/:id",
  requireAuth,
  requirePermission("customers.read"),
  async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.badRequest("Customer id must be a UUID.");

    const claims = c.get("claims");
    const full = canSeeFullPhone(claims.app_metadata.roles);

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      SELECT id, phone, phone_raw, full_name_ar, full_name_en, duplicate_of,
             notes, is_active, created_at, updated_at
        FROM customers
       WHERE id = ${id}::uuid AND deleted_at IS NULL
       LIMIT 1
    `,
    );

    const row = rows[0];
    if (!row) throw Errors.notFound("Customer");
    return c.json(
      {
        ...row,
        phone: full ? row.phone : maskPhone(String(row.phone)),
        phone_raw: full ? row.phone_raw : undefined,
      },
      200,
    );
  },
);
