import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withSystem, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Storefront catalogue - public reads.
 *
 * ## Why one transaction
 *
 * The tenant is established by `fn_resolve_storefront_token`, which sets the
 * *transaction-local* GUC `app.storefront_company_id`. That GUC evaporates when the
 * transaction ends, so the resolve and the read must share one - a middleware that
 * resolved the token and then handed the request on would find an empty GUC and
 * every query would raise `NO_TENANT_CONTEXT`. The whole operation therefore lives
 * inside a single `withSystem` call, exactly as `createOrderStorefront` does.
 *
 * ## Why `withSystem` is acceptable here
 *
 * There is no JWT to bind to `authenticated`; the token is the identity. The bypass
 * is bounded: it resolves to ONE tenant, and each `SECURITY DEFINER` function
 * re-reads the GUC and filters every row by it, so the role this runs as cannot
 * widen what a caller sees.
 */

export interface StorefrontCategory {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  model_count: number;
}

export interface StorefrontModelSummary {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  category_id: string;
  sale_price: number;
  hero_image_key: string | null;
  variant_count: number;
  in_stock: boolean;
}

export interface StorefrontModelPage {
  models: StorefrontModelSummary[];
  total: number;
}

export interface StorefrontVariant {
  id: string;
  sku: string;
  color_id: string;
  color_code: string;
  color_name_ar: string;
  color_name_en: string;
  color_hex: string;
  size_id: string;
  size_code: string;
  size_name_ar: string;
  size_name_en: string;
  available: boolean;
}

export interface StorefrontModelDetail {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  description_ar: string | null;
  description_en: string | null;
  category_id: string;
  category_slug: string;
  category_name_ar: string;
  category_name_en: string;
  sale_price: number;
  images: {
    id: string;
    key: string;
    width: number | null;
    height: number | null;
    alt_ar: string | null;
    alt_en: string | null;
  }[];
  variants: StorefrontVariant[];
}

export interface StorefrontBranch {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  city_ar: string | null;
  city_en: string | null;
}

/**
 * Resolve the token and run `fn` inside the same transaction.
 *
 * One place for the resolution means a route cannot forget it, and a failure is
 * always the same 401 with the same code.
 */
async function withStorefront<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  if (!token || token.length < 16) {
    throw Errors.unauthorized("A storefront token is required.", "STOREFRONT_TOKEN_REQUIRED");
  }

  try {
    return await withSystem(env, async (sql) => {
      const rows = await sql<{ company: string | null }[]>`
        SELECT fn_resolve_storefront_token(${token})::text AS company
      `;
      if (!rows[0]?.company) {
        // One message for "unknown" and "revoked": the caller learns nothing.
        throw Errors.unauthorized("Invalid storefront token.", "STOREFRONT_TOKEN_INVALID");
      }
      return fn(sql);
    });
  } catch (error) {
    throw asApiError(error);
  }
}

export function listStorefrontCategories(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
): Promise<StorefrontCategory[]> {
  return withStorefront(env, token, async (sql) => {
    return sql<StorefrontCategory[]>`
      SELECT id, slug, name_ar, name_en, model_count FROM fn_storefront_catalog_categories()
    `;
  });
}

export function listStorefrontModels(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
  query: { limit: number; offset: number; categoryId: string | null; search: string | null },
): Promise<StorefrontModelPage> {
  return withStorefront(env, token, async (sql) => {
    const rows = await sql<(StorefrontModelSummary & { total_count: string })[]>`
      SELECT id, code, name_ar, name_en, category_id, sale_price::int8 AS sale_price,
             hero_image_key, variant_count, in_stock, total_count
        FROM fn_storefront_catalog_models(
          ${query.limit}, ${query.offset},
          ${query.categoryId}::uuid, ${query.search})
    `;
    // `numeric` comes back from postgres.js as a STRING (it cannot map to a JS
    // number without losing precision), so it is converted here. Every price in
    // this system is whole piastres, well inside Number.MAX_SAFE_INTEGER, so the
    // conversion is exact — and the storefront needs a number to format.
    const models = rows.map(({ total_count: _ignored, ...m }) => ({
      ...m,
      sale_price: Number(m.sale_price),
    }));

    // `total_count` is a window over the whole filtered set; every row carries it.
    const total = rows.length > 0 ? Number(rows[0]!.total_count) : 0;
    return { models, total };
  });
}

export function listStorefrontBranches(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
): Promise<StorefrontBranch[]> {
  return withStorefront(env, token, async (sql) => {
    return sql<StorefrontBranch[]>`
      SELECT id, code, name_ar, name_en, city_ar, city_en FROM fn_storefront_catalog_branches()
    `;
  });
}

export function getStorefrontModel(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
  modelId: string,
): Promise<StorefrontModelDetail | null> {
  return withStorefront(env, token, async (sql) => {
    // The SQL function returns ONE jsonb document, so the row column is `jsonb` —
    // not `model`/`images`/`variants`, which was an earlier, wrong guess at its
    // shape. It returns NULL for a model in another tenant, which the route turns
    // into 404.
    const rows = await sql<{ details: StorefrontModelDetail | null }[]>`
      SELECT fn_storefront_catalog_model_details(${modelId}::uuid) AS details
    `;
    return rows[0]?.details ?? null;
  });
}
