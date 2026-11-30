import { describe, expect, it, beforeAll } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { getSql } from "../src/db/client";
import { TEST_ENV } from "./setup";

/**
 * The grants state machine (spec §4.10, D-55).
 *
 * The interesting cases are the ones a naive implementation gets wrong:
 *   - concurrent `use` must consume once, not twice
 *   - an expired grant must fail closed
 *   - only SYS_SUPER_ADMIN may approve
 */

interface Grant {
  id: string;
  status: string;
  uses_remaining: number;
}

let ownerToken: string;
let managerToken: string;

beforeAll(async () => {
  await resetAll();
  await loadFixtures();
  ownerToken = await tokenFor("SYS_SUPER_ADMIN");
  managerToken = await tokenFor("BRANCH_MANAGER");
});

async function requestGrant(triedBy = managerToken, feature = "settings.tax.rate"): Promise<Grant> {
  const res = await call("POST", "/v1/grants/request", {
    token: triedBy,
    body: { feature, scope: {}, reason: "needed to change the tax rate for Q4" },
  });
  expect(res.status).toBe(201);
  return (await res.json()) as Grant;
}

describe("grants lifecycle", () => {
  it("1. a branch manager can request a grant (PENDING)", async () => {
    const grant = await requestGrant();
    expect(grant.status).toBe("PENDING");
  });

  it("2. only SYS_SUPER_ADMIN may approve — SYS_ADMIN is refused", async () => {
    const grant = await requestGrant();
    const byAdmin = await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: await tokenFor("SYS_ADMIN"),
      body: { expires_in_minutes: 30, uses: 1 },
    });
    expect(byAdmin.status).toBe(403);

    const byOwner = await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: ownerToken,
      body: { expires_in_minutes: 30, uses: 1 },
    });
    expect(byOwner.status).toBe(200);
    expect(((await byOwner.json()) as Grant).status).toBe("APPROVED");
  });

  it("3. use consumes the single use and locks the grant (USED)", async () => {
    const grant = await requestGrant();
    await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: ownerToken,
      body: { expires_in_minutes: 30, uses: 1 },
    });

    const used = await call("POST", `/v1/grants/${grant.id}/use`, { token: managerToken });
    expect(used.status).toBe(200);
    const body = (await used.json()) as { status: string; consumed: boolean };
    expect(body.status).toBe("USED");
    expect(body.consumed).toBe(true);

    // A second use finds nothing left to consume.
    const again = await call("POST", `/v1/grants/${grant.id}/use`, { token: managerToken });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string }).status).toBe("USED");
  });

  it("4. concurrent use consumes exactly one use", async () => {
    const grant = await requestGrant();
    await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: ownerToken,
      body: { expires_in_minutes: 30, uses: 1 },
    });

    const [a, b] = await Promise.all([
      call("POST", `/v1/grants/${grant.id}/use`, { token: managerToken }),
      call("POST", `/v1/grants/${grant.id}/use`, { token: managerToken }),
    ]);

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ uses_remaining: number; status: string }[]>`
      SELECT uses_remaining, status::text AS status FROM permission_grants WHERE id = ${grant.id}::uuid
    `;
    // One use was real; the other saw zero remaining. Never negative.
    expect(rows[0]!.uses_remaining).toBe(0);
    expect(rows[0]!.status).toBe("USED");
  });

  it("5. an expired grant is EXPIRED on use, not usable", async () => {
    const grant = await requestGrant();
    await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: ownerToken,
      body: { expires_in_minutes: 30, uses: 1 },
    });

    // Move the clock: expire it directly, the way a real 30 minutes would.
    const sql = getSql(TEST_ENV);
    await sql`UPDATE permission_grants SET expires_at = now() - interval '1 minute' WHERE id = ${grant.id}::uuid`;

    const res = await call("POST", `/v1/grants/${grant.id}/use`, { token: managerToken });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("EXPIRED");

    // And the list endpoint auto-expires it on read.
    const list = await call("GET", "/v1/grants?status=APPROVED", { token: ownerToken });
    const body = (await list.json()) as { data: { id: string }[] };
    expect(body.data.find((g) => g.id === grant.id)).toBeUndefined();
  });

  it("6. rejection is terminal", async () => {
    const grant = await requestGrant();
    const rejected = await call("POST", `/v1/grants/${grant.id}/reject`, {
      token: ownerToken,
      body: { reason: "not justified" },
    });
    expect(rejected.status).toBe(200);
    expect(((await rejected.json()) as { status: string }).status).toBe("REJECTED");

    // A rejected grant cannot be approved afterwards.
    const approve = await call("POST", `/v1/grants/${grant.id}/approve`, {
      token: ownerToken,
      body: { expires_in_minutes: 30, uses: 1 },
    });
    expect(approve.status).toBe(409);
  });

  it("7. a low-role user cannot see another user's grant", async () => {
    const grant = await requestGrant();
    const listed = await call("GET", "/v1/grants", { token: await tokenFor("CASHIER") });
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as { data: { id: string }[] };
    expect(body.data.find((g) => g.id === grant.id)).toBeUndefined();

    // Nor may a cashier consume a grant they did not request.
    const use = await call("POST", `/v1/grants/${grant.id}/use`, {
      token: await tokenFor("CASHIER"),
    });
    expect(use.status).toBe(404);
  });

  it("8. an owner sees every grant in the company", async () => {
    const grant = await requestGrant();
    const listed = await call("GET", "/v1/grants", { token: ownerToken });
    const body = (await listed.json()) as { data: { id: string }[] };
    expect(body.data.some((g) => g.id === grant.id)).toBe(true);
  });
});
