import { describe, expect, it, beforeAll } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { resetLoginLimits, resetLoginLimitsKv } from "../src/auth/brute-force";
import { verifyAccessToken } from "../src/auth/tokens";
import { TEST_ENV, testKV } from "./setup";

beforeAll(async () => {
  await resetAll();
  await loadFixtures();
  // KV-backed counters (per-IP, per-phone) survive a plain in-memory reset.
  await resetLoginLimitsKv(testKV);
});

describe("POST /v1/auth/login", () => {
  it("issues an access and refresh token for valid credentials", async () => {
    const f = await loadFixtures();
    const res = await call("POST", "/v1/auth/login", {
      body: { phone: f.users.SYS_ADMIN.phone, pin: f.users.SYS_ADMIN.pin },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      expires_in: number;
      user: { roles: string[] };
    };

    expect(body.access_token.split(".")).toHaveLength(3);
    expect(body.refresh_token.length).toBeGreaterThan(20);
    expect(body.expires_in).toBe(900);
    expect(body.user.roles).toContain("SYS_ADMIN");
  });

  it("embeds app_metadata in the JWT so RLS can read it", async () => {
    const f = await loadFixtures();
    const res = await call("POST", "/v1/auth/login", {
      body: { phone: f.users.CASHIER.phone, pin: f.users.CASHIER.pin },
    });
    const { access_token } = (await res.json()) as { access_token: string };

    const claims = await verifyAccessToken(TEST_ENV, access_token);
    expect(claims.app_metadata.company_id).toBe(f.companyId);
    expect(claims.app_metadata.roles).toContain("CASHIER");
    expect(claims.app_metadata.branch_ids).toContain(f.branches[0]);
  });

  it("rejects a wrong PIN with 401 and a generic message", async () => {
    const f = await loadFixtures(); resetLoginLimitsKv(testKV);    const res = await call("POST", "/v1/auth/login", {
      body: { phone: f.users.SYS_ADMIN.phone, pin: "9999" },
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toBe("Invalid phone or PIN.");
  });

  it("returns the same message for an unknown phone (no enumeration)", async () => { resetLoginLimitsKv(testKV);    const res = await call("POST", "/v1/auth/login", {
      body: { phone: "+201999999999", pin: "1234" },
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toBe("Invalid phone or PIN.");
  });

  it("locks the account after five failures with 429 and retry_after", async () => {
    const f = await loadFixtures(); resetLoginLimitsKv(testKV);    const phone = f.users.ACCOUNTANT.phone;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await call("POST", "/v1/auth/login", { body: { phone, pin: "0000" } });
    }

    const res = await call("POST", "/v1/auth/login", { body: { phone, pin: "0000" } });
    expect(res.status).toBe(429);
    const body = (await res.json()) as { retry_after: number };
    expect(body.retry_after).toBeGreaterThan(0);

    // Even the correct PIN is refused while the window is open.
    const correct = await call("POST", "/v1/auth/login", {
      body: { phone, pin: f.users.ACCOUNTANT.pin },
    });
    expect(correct.status).toBe(429); resetLoginLimitsKv(testKV);  });
});

describe("refresh & logout", () => {
  it("rotates the refresh token and revokes the old one", async () => {
    const f = await loadFixtures(); resetLoginLimitsKv(testKV);    const login = await call("POST", "/v1/auth/login", {
      body: { phone: f.users.CASHIER.phone, pin: f.users.CASHIER.pin },
    });
    const first = (await login.json()) as { refresh_token: string };

    const refreshed = await call("POST", "/v1/auth/refresh", {
      body: { refresh_token: first.refresh_token },
    });
    expect(refreshed.status).toBe(200);
    const second = (await refreshed.json()) as { refresh_token: string; access_token: string };
    expect(second.refresh_token).not.toBe(first.refresh_token);

    // The old token is now dead.
    const reuse = await call("POST", "/v1/auth/refresh", {
      body: { refresh_token: first.refresh_token },
    });
    expect(reuse.status).toBe(401);
  });

  it("rejects a garbage refresh token", async () => {
    const res = await call("POST", "/v1/auth/refresh", {
      body: { refresh_token: "x".repeat(40) },
    });
    expect(res.status).toBe(401);
  });

  it("logout revokes every live session for the user", async () => {
    const f = await loadFixtures(); resetLoginLimitsKv(testKV);    const login = await call("POST", "/v1/auth/login", {
      body: { phone: f.users.CASHIER.phone, pin: f.users.CASHIER.pin },
    });
    const { refresh_token, access_token } = (await login.json()) as {
      refresh_token: string;
      access_token: string;
    };

    const out = await call("POST", "/v1/auth/logout", {
      token: access_token,
      body: { all_sessions: true },
    });
    expect(out.status).toBe(200);

    const reuse = await call("POST", "/v1/auth/refresh", { body: { refresh_token } });
    expect(reuse.status).toBe(401);
  });
});

describe("GET /v1/auth/me", () => {
  it("returns the caller's roles, branch scope and permission set", async () => {
    const res = await call("GET", "/v1/auth/me", { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      roles: string[];
      permissions: string[];
      settings_levels_visible: string[];
    };
    expect(body.roles).toContain("CASHIER");
    expect(body.permissions).toContain("sales.write");
    expect(body.permissions).not.toContain("settings.write");
    expect(body.settings_levels_visible).toEqual(["FREE"]);
  });

  it("gives the super admin every permission", async () => {
    const res = await call("GET", "/v1/auth/me", { token: await tokenFor("SYS_SUPER_ADMIN") });
    const body = (await res.json()) as { permissions: string[] };
    expect(body.permissions).toContain("settings.owner_only");
    expect(body.permissions).toContain("grants.approve");
    expect(body.settings_levels_visible).toContain("OWNER_ONLY");
  });
});

describe("2FA stub", () => {
  it("setup returns a base32 secret exactly once", async () => {
    const token = await tokenFor("SYS_ADMIN");
    const res = await call("POST", "/v1/auth/2fa/setup", { token, body: {} });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { secret: string; otpauth_url: string };
    expect(body.secret).toMatch(/^[A-Z2-7]{20}$/);
    expect(body.otpauth_url).toContain("otpauth://totp/");
  });

  it("verify accepts a six-digit code once a secret exists", async () => {
    const token = await tokenFor("SYS_ADMIN");
    await call("POST", "/v1/auth/2fa/setup", { token, body: {} });
    const res = await call("POST", "/v1/auth/2fa/verify", { token, body: { code: "123456" } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { verified: boolean };
    expect(body.verified).toBe(true);
  });
});
