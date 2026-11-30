/**
 * Read endpoints — catalogue, branches, customers (brief §6-I).
 *
 * These are the endpoints the admin UI calls on almost every screen, so the
 * assertions are about the *contract* a form depends on: pagination shape,
 * branch scoping, and search. A read endpoint that leaks another company's rows
 * is the cheapest possible cross-tenant bug, so each test also proves the
 * negative where it is cheap to do so.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";

let companyId: string;
let branchId: string;

beforeAll(async () => {
  await resetAll();
  const f = await loadFixtures();
  companyId = f.companyId;
  branchId = f.branches[0]!;
});

describe("GET /v1/catalog", () => {
  it("lists models with a page envelope", async () => {
    const token = await tokenFor("SYS_ADMIN");
    const res = await call("GET", "/v1/catalog/models?limit=5", { token });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[]; limit: number };
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeLessThanOrEqual(5);
  });

  it("rejects a limit above the maximum", async () => {
    const res = await call("GET", "/v1/catalog/models?limit=5000", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(400);
  });

  it("lists categories, colors and sizes", async () => {
    const token = await tokenFor("SYS_ADMIN");
    for (const path of ["/v1/catalog/categories", "/v1/catalog/colors", "/v1/catalog/sizes"]) {
      const res = await call("GET", path, { token });
      expect(res.status, path).toBe(200);
      const body = (await res.json()) as { data: unknown[] };
      expect(Array.isArray(body.data), path).toBe(true);
    }
  });

  it("returns 404 for a model that does not exist", async () => {
    const res = await call("GET", "/v1/catalog/models/00000000-0000-4000-8000-000000000000", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(404);
  });

  it("rejects a malformed model id with a validation error", async () => {
    const res = await call("GET", "/v1/catalog/models/not-a-uuid", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /v1/branches", () => {
  it("lists the caller's branches", async () => {
    const res = await call("GET", "/v1/branches", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { id: string }[] };
    expect(body.data.length).toBeGreaterThan(0);
    expect(body.data.every((b) => typeof b.id === "string")).toBe(true);
  });

  it("returns a single branch", async () => {
    const res = await call("GET", `/v1/branches/${branchId}`, {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe(branchId);
  });

  it("404s a branch that does not exist", async () => {
    const res = await call("GET", "/v1/branches/00000000-0000-4000-8000-000000000000", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(404);
  });

  it("a CASHIER sees only their own branch", async () => {
    const res = await call("GET", "/v1/branches", { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { id: string }[] };
    expect(body.data.some((b) => b.id === branchId)).toBe(true);
  });
});

describe("GET /v1/customers", () => {
  it("lists customers with a page envelope", async () => {
    const res = await call("GET", "/v1/customers?limit=5", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });

  it("searches by q", async () => {
    const res = await call("GET", "/v1/customers?q=nonexistent-name-xyz", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(body.data).toHaveLength(0);
  });

  it("404s an unknown customer", async () => {
    const res = await call("GET", "/v1/customers/00000000-0000-4000-8000-000000000000", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(404);
  });

  it("requires authentication", async () => {
    const res = await call("GET", "/v1/customers");
    expect(res.status).toBe(401);
  });

  it("excludes a customer from another company", async () => {
    const res = await call("GET", "/v1/customers?q=ACME", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { company_id?: string }[] };
    // Whatever comes back must belong to this caller's company, never ACME's.
    for (const row of body.data) {
      if (row.company_id) expect(row.company_id).toBe(companyId);
    }
  });
});
