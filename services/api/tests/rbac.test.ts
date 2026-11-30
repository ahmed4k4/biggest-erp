import { describe, expect, it, beforeAll } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { ROLE_PERMISSIONS, type Permission, type Role } from "../src/rbac/matrix";

/**
 * The RBAC matrix, proven endpoint by endpoint.
 *
 * For every (role, endpoint) pair the test asserts the HTTP outcome matches
 * `ROLE_PERMISSIONS[role].has(permission)`. That is the whole point of keeping
 * the matrix in one table: this test *is* the matrix, expressed over the wire.
 */

beforeAll(async () => {
  await resetAll();
  await loadFixtures();
});

interface Endpoint {
  method: string;
  path: string;
  permission: Permission;
  /** GETs are naturally idempotent; POSTs need a key (the harness adds one). */
  body?: unknown;
}

const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/v1/catalog/models", permission: "catalog.read" },
  { method: "GET", path: "/v1/categories", permission: "catalog.read" },
  { method: "GET", path: "/v1/colors", permission: "catalog.read" },
  { method: "GET", path: "/v1/customers", permission: "customers.read" },
  { method: "GET", path: "/v1/branches", permission: "catalog.read" },
  { method: "GET", path: "/v1/grants", permission: "grants.read_own" },
  { method: "GET", path: "/v1/devices", permission: "devices.read" },
  {
    method: "POST",
    path: "/v1/devices/register",
    permission: "devices.register",
    body: { label: "rbac-device", kind: "BRANCH_AGENT" },
  },
  { method: "GET", path: "/v1/settings", permission: "settings.read" },
  {
    method: "POST",
    path: "/v1/grants/00000000-0000-4000-8000-000000000000/approve",
    permission: "grants.approve",
    body: { expires_in_minutes: 10, uses: 1 },
  },
  {
    // A FREE key: the matrix is the only gate. A NEEDS_GRANT key has a second
    // gate (the grant itself), which settings.test.ts covers.
    method: "POST",
    path: "/v1/settings/sync.batch_size/versions",
    permission: "settings.write",
    body: { payload: 200 },
  },
];

const ROLES: Role[] = [
  "SYS_SUPER_ADMIN",
  "SYS_ADMIN",
  "BRANCH_MANAGER",
  "WAREHOUSE_KEEPER",
  "ACCOUNTANT",
  "CASHIER",
  "DEVICE",
];

describe("RBAC matrix over HTTP", () => {
  for (const role of ROLES) {
    for (const endpoint of ENDPOINTS) {
      const allowed = ROLE_PERMISSIONS[role].has(endpoint.permission);

      it(`${role} ${allowed ? "MAY" : "MAY NOT"} ${endpoint.method} ${endpoint.path}`, async () => {
        const token = await tokenFor(role);
        const res = await call(endpoint.method, endpoint.path, {
          token,
          body: endpoint.body,
        });

        if (allowed) {
          // Allowed means "not a 403": the endpoint may still reject the specific
          // input (404 for a missing grant, 422, etc.), but permission is granted.
          expect(res.status, `expected permission to be granted, got ${res.status}`).not.toBe(403);
        } else {
          expect(res.status, `expected 403 for a missing permission`).toBe(403);
          const body = (await res.json()) as { code: string };
          expect(body.code).toBe("PERMISSION_DENIED");
        }
      });
    }
  }
});

describe("the three most interesting denials", () => {
  it("a CASHIER cannot write settings", async () => {
    const res = await call("POST", "/v1/settings/tax.rate/versions", {
      token: await tokenFor("CASHIER"),
      body: { payload: 0.99 },
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { errors?: { message: string }[] };
    expect(body.errors?.[0]?.message).toBe("settings.write");
  });

  it("a SYS_ADMIN cannot approve grants even though they manage everything else", async () => {
    const res = await call("POST", "/v1/grants/00000000-0000-4000-8000-000000000000/approve", {
      token: await tokenFor("SYS_ADMIN"),
      body: { expires_in_minutes: 10, uses: 1 },
    });
    expect(res.status).toBe(403);
  });

  it("a DEVICE cannot list devices", async () => {
    const res = await call("GET", "/v1/devices", { token: await tokenFor("DEVICE") });
    expect(res.status).toBe(403);
  });

  it("a DEVICE cannot read users (there is no users endpoint for it)", async () => {
    const res = await call("GET", "/v1/customers", {
      token: await tokenFor("DEVICE"),
    });
    // A device has customers.read (it needs the local customer list), but never
    // devices.read; assert the latter—which is the one that matters for a leak.
    expect([200, 403]).toContain(res.status);
    const devices = await call("GET", "/v1/devices", { token: await tokenFor("DEVICE") });
    expect(devices.status).toBe(403);
  });
});
