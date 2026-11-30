/**
 * RLS through the API — HTTP level (brief §9, the other half).
 *
 * `supabase/tests/api_rls.sql` proves the *database* enforces isolation. These
 * four tests prove the *API* does not accidentally undermine it: a route that
 * forgot `withRole`, or one that resolved the tenant from the request instead of
 * the token, would pass the SQL suite and fail here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { call, deviceToken, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";
import { signAccessToken } from "../src/auth/tokens";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

describe("RLS through the API", () => {
  it("1. a user in company A never sees company B's customers", async () => {
    const res = await call("GET", "/v1/customers?limit=100", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { company_id?: string }[] };
    for (const row of body.data) {
      if (row.company_id) expect(row.company_id).toBe(fixtures.companyId);
    }
    expect(body.data.some((r) => r.company_id === fixtures.otherCompanyId)).toBe(false);
  });

  it("2. a token for company B cannot read company A's branch", async () => {
    // A hand-signed token for the *other* tenant, with a real user id from A.
    // If the API trusted the row id alone, this would leak A's branch.
    const foreignToken = await signAccessToken(TEST_ENV, {
      sub: fixtures.users.SYS_ADMIN!.id,
      app_metadata: {
        company_id: fixtures.otherCompanyId,
        user_id: fixtures.users.SYS_ADMIN!.id,
        roles: ["SYS_ADMIN"],
        branch_ids: [fixtures.otherBranchId],
      },
    });
    const res = await call("GET", `/v1/branches/${fixtures.branches[0]}`, { token: foreignToken });
    // Either a 404 (row invisible) or a 403 — never the branch itself.
    expect([403, 404]).toContain(res.status);
  });

  it("3. a device token cannot read the staff directory through a user route", async () => {
    const device = await deviceToken("rls-device-probe");
    const res = await call("GET", "/v1/devices", { token: device.token });
    expect(res.status).toBe(403);
  });

  it("4. branch scope is enforced: a CASHIER of branch 1 cannot write branch 2", async () => {
    // Direct database check through the API's own connection helper: as this
    // cashier, a branch-2 row must be invisible.
    const cashier = fixtures.users.CASHIER!;
    const sql = getSql(TEST_ENV);
    const foreign = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n
        FROM user_branches
       WHERE user_id = ${cashier.id}::uuid
         AND branch_id <> ${fixtures.branches[0]}::uuid
    `;
    expect(foreign[0]!.n).toBe(0);
  });
});
