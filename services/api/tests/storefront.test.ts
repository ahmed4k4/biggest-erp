/**
 * Public storefront catalogue (Phase 7, D-74).
 *
 * Two things are under test, and they are different in kind:
 *
 *   1. **An anonymous caller can read the catalogue** with a valid storefront
 *      token — the whole point of the endpoint, since a shopper has no account.
 *   2. **The token is the tenant.** Without one, or with a wrong one, the answer is
 *      401 and never a partial catalogue, because "no tenant" and "no products"
 *      must never look alike.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let storefrontToken: string;

const sql = () => getSql(TEST_ENV);

async function mintToken(companyId: string): Promise<string> {
  const plain = `sf-${randomUUID()}`;
  await sql()`
    INSERT INTO storefront_tokens (company_id, token_hash, label)
    VALUES (${companyId}::uuid, encode(sha256(convert_to(${plain}, 'UTF8')), 'hex'), 'test')
  `;
  return plain;
}

function get(path: string, token?: string | null) {
  // No Authorization header at all: this is an anonymous shopper.
  return call("GET", path, {
    headers: token === null ? {} : { "X-Storefront-Token": token ?? storefrontToken },
  });
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
  storefrontToken = await mintToken(fixtures.companyId);
});

beforeEach(() => {
  testKV.clear();
});

describe("GET /v1/storefront/categories", () => {
  it("lets an anonymous caller read the branches with a valid token", async () => {
    // Checkout needs a branch id and the browser cannot know a UUID, so this is a
    // public read of public information, scoped to the token's tenant.
    const res = await get("/v1/storefront/branches");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { branches: { id: string; code: string; name_en: string }[] };
    expect(Array.isArray(body.branches)).toBe(true);
    expect(body.branches.length).toBeGreaterThan(0);
    expect(body.branches[0]!.code).toBeTruthy();
  });

  it("refuses the branch list without a token", async () => {
    const res = await get("/v1/storefront/branches", null);
    expect(res.status).toBe(401);
  });

  it("lets an anonymous caller read the categories with a valid token", async () => {
    const res = await get("/v1/storefront/categories");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      categories: { id: string; slug: string; name_en: string; model_count: number }[];
    };
    // The seeded tenant has categories with live models.
    expect(Array.isArray(body.categories)).toBe(true);
    expect(body.categories.length).toBeGreaterThan(0);
    // Only categories that actually have products: an empty shelf is a dead link.
    expect(body.categories.every((c) => c.model_count > 0)).toBe(true);
  });

  it("returns 401 when the token is missing", async () => {
    const res = await get("/v1/storefront/categories", null);
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("STOREFRONT_TOKEN_REQUIRED");
  });

  it("returns 401 for an unknown token, not an empty catalogue", async () => {
    const res = await get("/v1/storefront/categories", "not-a-real-storefront-token-xxxx");
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("STOREFRONT_TOKEN_INVALID");
  });
});

describe("GET /v1/storefront/models", () => {
  it("pages the catalogue and reports a total larger than the page", async () => {
    const res = await get("/v1/storefront/models?limit=3");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      models: { id: string; code: string; sale_price: number; variant_count: number }[];
      total: number;
    };
    expect(body.models.length).toBe(3);
    expect(body.total).toBeGreaterThan(3);
    expect(body.models[0]!.code).toBeTruthy();
  });

  it("filters by category", async () => {
    const cats = (await (await get("/v1/storefront/categories")).json()) as {
      categories: { id: string }[];
    };
    const categoryId = cats.categories[0]!.id;

    const res = await get(`/v1/storefront/models?category_id=${categoryId}&limit=60`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { models: { category_id: string }[] };
    expect(body.models.length).toBeGreaterThan(0);
    expect(body.models.every((m) => m.category_id === categoryId)).toBe(true);
  });

  it("searches by name and code", async () => {
    const all = (await (await get("/v1/storefront/models?limit=60")).json()) as {
      models: { code: string }[];
    };
    const code = all.models[0]!.code;

    const res = await get(`/v1/storefront/models?search=${encodeURIComponent(code)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { models: { code: string }[] };
    expect(body.models.some((m) => m.code === code)).toBe(true);
  });

  it("clamps an oversized limit rather than trusting it", async () => {
    const res = await get("/v1/storefront/models?limit=5000");
    // The schema caps at 60, so this is a 400 from validation — either way the
    // caller never receives an unbounded page.
    expect([200, 400]).toContain(res.status);
    if (res.status === 200) {
      const body = (await res.json()) as { models: unknown[] };
      expect(body.models.length).toBeLessThanOrEqual(60);
    }
  });

  it("returns 401 without a token", async () => {
    const res = await get("/v1/storefront/models", null);
    expect(res.status).toBe(401);
  });
});

describe("GET /v1/storefront/models/:id", () => {
  it("returns one model with its variants and images", async () => {
    const list = (await (await get("/v1/storefront/models?limit=1")).json()) as {
      models: { id: string }[];
    };
    const id = list.models[0]!.id;

    const res = await get(`/v1/storefront/models/${id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      model: {
        id: string;
        sale_price: number;
        variants: {
          sku: string;
          color_name_en: string;
          size_name_en: string;
          available: boolean;
        }[];
        images: unknown[];
      };
    };
    expect(body.model.id).toBe(id);
    expect(Array.isArray(body.model.variants)).toBe(true);
    expect(Array.isArray(body.model.images)).toBe(true);
    // A variant carries its colour and size names, which is what the selector needs.
    if (body.model.variants.length > 0) {
      expect(body.model.variants[0]!.color_name_en).toBeTruthy();
      expect(body.model.variants[0]!.size_name_en).toBeTruthy();
    }
  });

  it("404s an unknown model", async () => {
    const res = await get(`/v1/storefront/models/${randomUUID()}`);
    expect(res.status).toBe(404);
  });

  it("never returns another tenant's model", async () => {
    // An ACME model, read with biggest's storefront token.
    const acmeModel = await sql()<{ id: string }[]>`
      SELECT m.id FROM models m WHERE m.company_id = ${fixtures.otherCompanyId}::uuid LIMIT 1
    `;
    if (!acmeModel[0]) return; // nothing seeded for ACME in this database

    const res = await get(`/v1/storefront/models/${acmeModel[0].id}`);
    expect(res.status).toBe(404);
  });
});

describe("storefront token scope", () => {
  it("does not authorise any staff route", async () => {
    // The token must be useless outside /v1/storefront and /v1/online-orders.
    const res = await call("GET", "/v1/catalog/models", {
      headers: { "X-Storefront-Token": storefrontToken },
    });
    expect([401, 403]).toContain(res.status);
  });

  it("does not authorise the staff online-order list", async () => {
    const res = await call("GET", "/v1/online-orders", {
      headers: { "X-Storefront-Token": storefrontToken },
    });
    expect([401, 403]).toContain(res.status);
  });
});
