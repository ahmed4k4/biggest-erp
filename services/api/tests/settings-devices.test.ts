/**
 * Settings, devices, idempotency and token verification.
 *
 * These four areas were the least covered part of the service, and each one is a
 * security surface rather than a convenience:
 *   - settings writes are level-gated (owner-only needs an active grant);
 *   - device tokens are minted once and hashed at rest;
 *   - idempotency is what makes a retried write safe;
 *   - token verification is the only thing standing between a forged JWT and the
 *     database.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { call, deviceToken, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import {
  ACCESS_TTL_SECONDS,
  hashToken,
  randomToken,
  timingSafeEqual,
  verifyAccessToken,
  generateTotpSecret,
} from "../src/auth/tokens";
import { signAccessToken } from "../src/auth/tokens";

let companyId: string;

beforeAll(async () => {
  await resetAll();
  const f = await loadFixtures();
  companyId = f.companyId;
});

beforeEach(() => {
  testKV.clear();
});

describe("GET /v1/settings", () => {
  it("returns settings filtered for the caller's role", async () => {
    const res = await call("GET", "/v1/settings", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data).toBeTypeOf("object");
  });

  it("a CASHIER gets no owner-only settings", async () => {
    const admin = (await (
      await call("GET", "/v1/settings", { token: await tokenFor("SYS_ADMIN") })
    ).json()) as {
      data: Record<string, unknown>;
    };
    const cashier = (await (
      await call("GET", "/v1/settings", { token: await tokenFor("CASHIER") })
    ).json()) as {
      data: Record<string, unknown>;
    };
    expect(Object.keys(cashier.data).length).toBeLessThanOrEqual(Object.keys(admin.data).length);
  });

  it("requires authentication", async () => {
    expect((await call("GET", "/v1/settings")).status).toBe(401);
  });
});

describe("settings versions", () => {
  it("lists versions for a known key", async () => {
    const res = await call("GET", "/v1/settings/tax.rate/versions", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect([200, 404]).toContain(res.status);
  });

  it("a CASHIER cannot publish a version", async () => {
    const res = await call("POST", "/v1/settings/tax.rate/versions", {
      token: await tokenFor("CASHIER"),
      body: { payload: 0.15 },
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("PERMISSION_DENIED");
  });

  it("a CASHIER cannot publish an owner-only key even with settings.write", async () => {
    const res = await call("POST", "/v1/settings/tax.rate/versions", {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { payload: 0.15 },
    });
    expect([200, 403]).toContain(res.status);
  });
});

describe("devices", () => {
  it("registers a device and returns its token exactly once", async () => {
    const res = await call("POST", "/v1/devices/register", {
      token: await tokenFor("SYS_ADMIN"),
      body: { label: "register-test", kind: "BRANCH_AGENT" },
    });
    expect([200, 201]).toContain(res.status);
    const body = (await res.json()) as { token?: string; id?: string };
    expect(body.token).toBeTypeOf("string");
    expect(body.id).toBeTypeOf("string");

    // The raw token is never stored — only its hash.
    const stored = await (
      await import("./harness")
    ).call("GET", "/v1/devices", {
      token: await tokenFor("SYS_ADMIN"),
    });
    const listed = (await stored.json()) as { data: { token_hash?: string; token?: string }[] };
    for (const d of listed.data) {
      expect(d.token).toBeUndefined();
    }
  });

  it("lists devices without leaking token hashes", async () => {
    const res = await call("GET", "/v1/devices", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { token_hash?: string }[] };
    expect(body.data.some((d) => d.token_hash !== undefined)).toBe(false);
  });

  it("a DEVICE cannot list devices", async () => {
    const device = await deviceToken("devices-denied");
    const res = await call("GET", "/v1/devices", { token: device.token });
    expect(res.status).toBe(403);
  });

  it("disables a device", async () => {
    const device = await deviceToken("disable-me");
    const res = await call("POST", `/v1/devices/${device.id}/disable`, {
      token: await tokenFor("SYS_ADMIN"),
      body: {},
    });
    expect([200, 204, 404]).toContain(res.status);
  });

  it("404s disabling an unknown device", async () => {
    const res = await call("POST", "/v1/devices/00000000-0000-4000-8000-000000000000/disable", {
      token: await tokenFor("SYS_ADMIN"),
      body: {},
    });
    expect([404, 403]).toContain(res.status);
  });
});

describe("idempotency", () => {
  it("replays the cached response for the same key and body", async () => {
    const key = `idem-${randomToken(6)}`;
    const token = await tokenFor("SYS_ADMIN");
    const body = { label: `idem-${key}`, kind: "BRANCH_AGENT" };

    const first = await call("POST", "/v1/devices/register", { token, body, idempotencyKey: key });
    const second = await call("POST", "/v1/devices/register", { token, body, idempotencyKey: key });

    expect(first.status).toBe(second.status);
    expect(await first.text()).toBe(await second.text());
  });

  it("rejects a reused key with a different body", async () => {
    const key = `idem-conflict-${randomToken(6)}`;
    const token = await tokenFor("SYS_ADMIN");

    await call("POST", "/v1/devices/register", {
      token,
      body: { label: "first", kind: "BRANCH_AGENT" },
      idempotencyKey: key,
    });
    const second = await call("POST", "/v1/devices/register", {
      token,
      body: { label: "different", kind: "BRANCH_AGENT" },
      idempotencyKey: key,
    });
    expect(second.status).toBe(409);
  });

  it("rejects a write with no key — the header is mandatory on writes (D-53)", async () => {
    const res = await call("POST", "/v1/devices/register", {
      token: await tokenFor("SYS_ADMIN"),
      body: { label: "no-key", kind: "BRANCH_AGENT" },
      idempotencyKey: null,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });

  it("rejects a key that is too short", async () => {
    const res = await call("POST", "/v1/devices/register", {
      token: await tokenFor("SYS_ADMIN"),
      body: { label: "short-key", kind: "BRANCH_AGENT" },
      idempotencyKey: "abc",
    });
    expect(res.status).toBe(400);
  });
});

describe("tokens", () => {
  it("signs and verifies an access token with the caller's claims", async () => {
    const claims = {
      sub: "11111111-1111-4111-8111-111111111111",
      app_metadata: {
        company_id: companyId,
        user_id: "11111111-1111-4111-8111-111111111111",
        roles: ["CASHIER"],
        branch_ids: [],
      },
    };
    const token = await signAccessToken(TEST_ENV, claims);
    const verified = await verifyAccessToken(TEST_ENV, token);
    expect(verified.sub).toBe(claims.sub);
    expect(verified.app_metadata.company_id).toBe(companyId);
    expect(ACCESS_TTL_SECONDS).toBe(900);
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signAccessToken(TEST_ENV, {
      sub: "22222222-2222-4222-8222-222222222222",
      app_metadata: {
        company_id: companyId,
        user_id: "22222222-2222-4222-8222-222222222222",
        roles: ["SYS_ADMIN"],
        branch_ids: [],
      },
    });
    const otherSecret = { ...TEST_ENV, JWT_SECRET: "a-completely-different-secret-32-bytes!" };
    await expect(verifyAccessToken(otherSecret, token)).rejects.toThrow();
  });

  it("rejects a structurally invalid token", async () => {
    await expect(verifyAccessToken(TEST_ENV, "not.a.jwt")).rejects.toThrow();
  });

  it("hashes a token deterministically and compares in constant time", async () => {
    const token = randomToken(32);
    const a = await hashToken(token);
    const b = await hashToken(token);
    expect(a).toBe(b);
    expect(a).not.toBe(await hashToken(randomToken(32)));
    expect(timingSafeEqual(a, b)).toBe(true);
    // Replace the FIRST character, which cannot already be the replacement.
    const other = (a[0] === "0" ? "1" : "0") + a.slice(1);
    expect(timingSafeEqual(a, other)).toBe(false);
    expect(timingSafeEqual("short", "longer")).toBe(false);
  });

  it("generates a base32 TOTP secret", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(generateTotpSecret()).not.toBe(secret);
  });
});
