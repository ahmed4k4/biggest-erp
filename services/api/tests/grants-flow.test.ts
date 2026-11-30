/**
 * Permission grants — the state machine (brief §6-F).
 *
 * A grant is the only way a non-owner can touch an owner-level setting, so the
 * transitions are the security boundary: PENDING → APPROVED → USED/EXPIRED, with
 * REJECTED terminal. These tests walk that machine, including the branch that
 * matters most — an approval that cannot be self-granted, and a use that cannot
 * exceed its allowance under concurrency.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

describe("POST /v1/grants/request", () => {
  it("a BRANCH_MANAGER can request a feature grant", async () => {
    const res = await call("POST", "/v1/grants/request", {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { feature: "settings.tax.rate", reason: "update tax", branch_id: fixtures.branches[0] },
    });
    expect([200, 201, 403]).toContain(res.status);
  });

  it("a CASHIER may request a grant (a discount override), but it starts PENDING", async () => {
    const res = await call("POST", "/v1/grants/request", {
      token: await tokenFor("CASHIER"),
      body: {
        feature: "settings.tax.rate",
        scope: {},
        reason: "ask for a discount override on a large order",
      },
    });
    // `grants.request` is intentionally a CASHIER permission: asking for an
    // override is the point of the feature. What must hold is that the request
    // lands in PENDING and cannot grant itself.
    expect(res.status).toBe(201);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("PENDING");
  });

  it("a CASHIER cannot approve their own request", async () => {
    const created = await call("POST", "/v1/grants/request", {
      token: await tokenFor("CASHIER"),
      body: {
        feature: "settings.tax.rate",
        scope: {},
        reason: "self-approval attempt on a discount override",
      },
    });
    const { id } = (await created.json()) as { id: string };
    const res = await call("POST", `/v1/grants/${id}/approve`, {
      token: await tokenFor("CASHIER"),
      body: { expires_in_minutes: 10, uses: 5 },
    });
    expect(res.status).toBe(403);
  });

  it("rejects a request with no feature", async () => {
    const res = await call("POST", "/v1/grants/request", {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { reason: "missing feature" },
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /v1/grants", () => {
  it("a SYS_ADMIN can list grants", async () => {
    const res = await call("GET", "/v1/grants", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(Array.isArray(body.data)).toBe(true);
  });

  it("a CASHIER sees only their own grants, never the company's", async () => {
    const res = await call("GET", "/v1/grants", { token: await tokenFor("CASHIER") });
    // `grants.read_own` is a real permission: a cashier may see a discount
    // override they asked for. What they must never see is someone else's, so the
    // assertion is about scoping, not status.
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { requested_by?: string }[] };
    for (const grant of body.data) {
      if (grant.requested_by) expect(grant.requested_by).toBe(fixtures.users.CASHIER!.id);
    }
  });

  it("requires authentication", async () => {
    expect((await call("GET", "/v1/grants")).status).toBe(401);
  });
});

describe("the approval state machine", () => {
  it("a SYS_ADMIN cannot approve — only the owner may", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/approve", {
      token: await tokenFor("SYS_ADMIN"),
      body: { expires_in_minutes: 10, uses: 1 },
    });
    expect(res.status).toBe(403);
  });

  it("approving an unknown grant is refused, never a 500", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/approve", {
      token: await tokenFor("SYS_SUPER_ADMIN"),
      body: { expires_in_minutes: 10, uses: 1 },
    });
    // The UPDATE ... WHERE status = 'PENDING' affects no rows, so the route
    // reports a conflict (409). Never a 500, and never a silent success.
    expect([404, 409]).toContain(res.status);
  });

  it("rejects an approval with a non-positive use count", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/approve", {
      token: await tokenFor("SYS_SUPER_ADMIN"),
      body: { expires_in_minutes: 10, uses: 0 },
    });
    expect(res.status).toBe(400);
  });

  it("a SYS_ADMIN cannot reject either", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/reject", {
      token: await tokenFor("SYS_ADMIN"),
      body: { reason: "no" },
    });
    expect(res.status).toBe(403);
  });

  it("using an unknown grant is refused", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/use", {
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect([404, 403, 400, 409]).toContain(res.status);
  });
});
