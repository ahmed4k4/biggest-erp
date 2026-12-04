import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import {
  getStorefrontModel,
  listStorefrontBranches,
  listStorefrontCategories,
  listStorefrontModels,
} from "../services/storefront";

/**
 * Public storefront reads (Phase 7).
 *
 * Every route here is anonymous: the `X-Storefront-Token` header is the credential,
 * resolved to a tenant inside the service. There is no `requireAuth` and no
 * permission check, because a shopper has neither an account nor a role.
 *
 * This router is deliberately separate from `/v1/catalog/*`, which stays
 * staff-only. A token cannot reach anything outside this prefix and
 * `/v1/online-orders`.
 */
export const storefrontRoutes = new Hono<AppEnv>();

/** The token is read in the service, not validated by a schema, so 401 precedes 400. */
function token(c: { req: { header: (n: string) => string | undefined } }): string {
  return c.req.header("X-Storefront-Token") ?? "";
}

const ModelQuery = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(24),
  offset: z.coerce.number().int().min(0).default(0),
  category_id: z.string().uuid().optional(),
  search: z.string().trim().min(1).max(80).optional(),
});

const ModelIdParam = z.object({ id: z.string().uuid() });

storefrontRoutes.get("/categories", async (c) => {
  const categories = await listStorefrontCategories(c.env, token(c));
  return c.json({ categories }, 200);
});

/**
 * The tenant's branches.
 *
 * Checkout needs a `branch_id` to attach the order to, and a browser has no way to
 * know a UUID. These are public places (they are on the shop window), and the
 * function is scoped by the token's tenant like every other read here.
 */
storefrontRoutes.get("/branches", async (c) => {
  const branches = await listStorefrontBranches(c.env, token(c));
  return c.json({ branches }, 200);
});

storefrontRoutes.get("/models", zValidator("query", ModelQuery, validationHook), async (c) => {
  const q = c.req.valid("query");
  const page = await listStorefrontModels(c.env, token(c), {
    limit: q.limit,
    offset: q.offset,
    categoryId: q.category_id ?? null,
    search: q.search ?? null,
  });
  return c.json(page, 200);
});

storefrontRoutes.get(
  "/models/:id",
  zValidator("param", ModelIdParam, validationHook),
  async (c) => {
    const { id } = c.req.valid("param");
    const model = await getStorefrontModel(c.env, token(c), id);
    // NULL is "no such model in this tenant" — never a scope error, because the
    // storefront has no caller who could have been allowed in.
    if (!model) return c.json({ code: "NOT_FOUND", title: "Product not found." }, 404);
    return c.json({ model }, 200);
  },
);
