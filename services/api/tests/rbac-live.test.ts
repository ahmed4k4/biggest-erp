/**
 * RBAC reads roles from the **database**, not the token (D-48 / brief §R4).
 *
 * A JWT is a snapshot. If the middleware trusted it, a demoted employee would keep
 * their access for the life of the token, and a stolen token would be as good as
 * the roles it claims. These tests prove the opposite: revoke a role in the
 * database and the *very next request* is denied, using the same token.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";
import type { Role } from "../src/rbac/matrix";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

/** Remove one role from a fixture user and put it back afterwards. */
async function withoutRole<T>(role: Role, fn: () => Promise<T>): Promise<T> {
  const user = fixtures.users[role]!;
  const sql = getSql(TEST_ENV);
  await sql`
    DELETE FROM user_roles
     WHERE user_id = ${user.id}::uuid AND role_code = ${role}::text::role_code
  `;
  try {
    return await fn();
  } finally {
    await sql`
      INSERT INTO user_roles (company_id, user_id, role_code)
      VALUES (${fixtures.companyId}::uuid, ${user.id}::uuid, ${role}::text::role_code)
      ON CONFLICT DO NOTHING
    `;
  }
}

describe("roles come from the database", () => {
  it("a SYS_ADMIN with a valid token can list devices", async () => {
    const token = await tokenFor("SYS_ADMIN");
    const res = await call("GET", "/v1/devices", { token });
    expect(res.status).toBe(200);
  });

  it("the SAME token is denied once the role is revoked in the DB", async () => {
    const token = await tokenFor("SYS_ADMIN");

    // Sanity: it works before revocation.
    expect((await call("GET", "/v1/devices", { token })).status).toBe(200);

    const denied = await withoutRole("SYS_ADMIN", async () => {
      const res = await call("GET", "/v1/devices", { token });
      return res.status;
    });

    // The token is unchanged and still cryptographically valid — but the role is
    // gone from `user_roles`, so the request must be refused.
    expect(denied).toBe(403);
  });

  it("restores access when the role is re-granted", async () => {
    const token = await tokenFor("SYS_ADMIN");
    await withoutRole("SYS_ADMIN", async () => {
      expect((await call("GET", "/v1/devices", { token })).status).toBe(403);
    });
    // `withoutRole` restores the grant in its `finally`.
    expect((await call("GET", "/v1/devices", { token })).status).toBe(200);
  });

  it("a token claiming a role the user does not hold grants nothing", async () => {
    // A CASHIER token, but the user's DB roles are CASHIER — asking for a
    // SYS_ADMIN-only endpoint must fail. This is the escalation attempt: the
    // token is what an attacker controls, the database is what decides.
    const cashierToken = await tokenFor("CASHIER");
    const res = await call("GET", "/v1/devices", { token: cashierToken });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string; missing?: string };
    expect(body.code).toBe("PERMISSION_DENIED");
    expect(body.missing).toBe("devices.read");
  });
});
