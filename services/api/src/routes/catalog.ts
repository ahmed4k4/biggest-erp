import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import { ModelListQuery, PageQuery } from "../schemas";

/**
 * Catalogue reads — spec §4.4.
 *
 * Every query goes through `withRole`, so the Phase-2 policies decide which
 * company's rows come back. The handlers never filter by `company_id`
 * themselves: if they did, a missing filter would be an RLS bypass (D-44).
 */

export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.get(
  "/catalog/models",
  requireAuth,
  requirePermission("catalog.read"),
  zValidator("query", ModelListQuery, validationHook),
  async (c) => {
    const { limit, offset, category_id, q } = c.req.valid("query");
    const claims = c.get("claims");

    const rows = await withRole(
      c.env,
      claims,
      (sql) => sql`
      SELECT m.id, m.code, m.name_ar, m.name_en, m.category_id, m.sale_price,
             m.is_active, m.created_at, m.updated_at,
             (SELECT count(*)::int FROM variants v WHERE v.model_id = m.id AND v.deleted_at IS NULL) AS variant_count
        FROM models m
       WHERE m.deleted_at IS NULL
         AND (${category_id ?? null}::uuid IS NULL OR m.category_id = ${category_id ?? null}::uuid)
         AND (${q ?? null}::text IS NULL
              OR m.name_ar ILIKE '%' || ${q ?? null} || '%'
              OR m.name_en ILIKE '%' || ${q ?? null} || '%'
              OR m.code ILIKE '%' || ${q ?? null} || '%')
       ORDER BY m.code
       LIMIT ${limit} OFFSET ${offset}
    `,
    );

    return c.json({ data: rows, pagination: { limit, offset, count: rows.length } }, 200);
  },
);

catalogRoutes.get(
  "/catalog/models/:id",
  requireAuth,
  requirePermission("catalog.read"),
  async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.badRequest("Model id must be a UUID.");

    const result = await withRole(c.env, c.get("claims"), async (sql) => {
      const models = await sql`
        SELECT m.*, cat.name_ar AS category_name_ar, cat.name_en AS category_name_en
          FROM models m
          LEFT JOIN categories cat ON cat.id = m.category_id
         WHERE m.id = ${id}::uuid AND m.deleted_at IS NULL
         LIMIT 1
      `;
      if (models.length === 0) return null;

      const variants = await sql`
        SELECT v.id, v.sku, v.barcode_ean13, v.is_active,
               c.code AS color_code, c.name_ar AS color_name_ar, c.name_en AS color_name_en, c.hex,
               s.code AS size_code, s.name_ar AS size_name_ar, s.name_en AS size_name_en
          FROM variants v
          JOIN colors c ON c.id = v.color_id
          JOIN sizes  s ON s.id = v.size_id
         WHERE v.model_id = ${id}::uuid AND v.deleted_at IS NULL
         ORDER BY c.code, s.sort_order
      `;

      const images = await sql`
        SELECT id, r2_key, width, height, alt_ar, alt_en, ordering
          FROM model_images
         WHERE model_id = ${id}::uuid AND deleted_at IS NULL
         ORDER BY ordering
      `;

      return { ...models[0], variants, images };
    });

    if (!result) throw Errors.notFound("Model");
    return c.json(result, 200);
  },
);

catalogRoutes.get("/catalog/categories", requireAuth, requirePermission("catalog.read"), async (c) => {
  const rows = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
      SELECT id, parent_id, slug, name_ar, name_en, sort_order, is_active
        FROM categories
       WHERE deleted_at IS NULL
       ORDER BY sort_order, slug
    `,
  );
  return c.json({ data: rows }, 200);
});

catalogRoutes.get("/catalog/colors", requireAuth, requirePermission("catalog.read"), async (c) => {
  const rows = await withRole(
    c.env,
    c.get("claims"),
    (sql) => sql`
    SELECT id, code, name_ar, name_en, hex, sort_order, is_active
      FROM colors
     WHERE deleted_at IS NULL
     ORDER BY sort_order, code
  `,
  );
  return c.json({ data: rows }, 200);
});

catalogRoutes.get(
  "/catalog/sizes",
  requireAuth,
  requirePermission("catalog.read"),
  zValidator("query", PageQuery.partial(), validationHook),
  async (c) => {
    const rows = await withRole(
      c.env,
      c.get("claims"),
      (sql) => sql`
      SELECT id, code, name_ar, name_en, sort_order, is_active
        FROM sizes
       WHERE deleted_at IS NULL
       ORDER BY sort_order, code
    `,
    );
    return c.json({ data: rows }, 200);
  },
);
