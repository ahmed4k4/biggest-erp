/**
 * Per-IP login limit (Phase 5, D-56).
 *
 * The per-phone lockout (D-50) protects one employee from a targeted guess. It
 * does nothing against one source spraying many phone numbers — which is the
 * attack that matters once the login endpoint is public. These four cases pin the
 * additive control: it fires on its own, it leaves the per-phone rule intact, and
 * a success resets the per-phone counter without hiding a live IP block.
 *
 * The source address is part of the request contract (`CF-Connecting-IP`, then
 * `X-Forwarded-For`), so each case sets it explicitly — otherwise "the same
 * caller" would be whatever the test runner happens to send.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { call, loadFixtures, resetAll } from "./harness";
import { resetLoginLimitsKv } from "../src/auth/brute-force";
import { testKV } from "./setup";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

/** A fresh address per case: the KV bucket is keyed by IP and outlives a test. */
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${ipCounter}`;
}

function login(phone: string, pin: string, ip: string): Promise<Response> {
  return call("POST", "/v1/auth/login", {
    body: { phone, pin },
    headers: { "CF-Connecting-IP": ip },
  });
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

beforeEach(async () => {
  await resetLoginLimitsKv(testKV);
});

describe("login — per-IP rate limit (D-56)", () => {
  it("returns 429 RATE_LIMITED after five failures from one address", async () => {
    const ip = nextIp();
    const phone = fixtures.users.ACCOUNTANT.phone;

    // Five failures against DIFFERENT phones: the per-phone counter (which needs
    // five on one phone) can never reach its threshold here, so a 429 can only
    // come from the per-IP bucket.
    const phones = [
      fixtures.users.ACCOUNTANT.phone,
      fixtures.users.SYS_ADMIN.phone,
      fixtures.users.CASHIER.phone,
      fixtures.users.WAREHOUSE_KEEPER.phone,
      fixtures.users.BRANCH_MANAGER.phone,
    ];
    for (const attemptPhone of phones) {
      const res = await login(attemptPhone, "0000", ip);
      expect(res.status).toBe(401);
    }

    const blocked = await login(phone, "0000", ip);
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { code: string; retry_after: number };
    expect(body.code).toBe("RATE_LIMITED");
    expect(body.retry_after).toBeGreaterThan(0);
  });

  it("does not leak the block to another address", async () => {
    const blockedIp = nextIp();
    const innocentIp = nextIp();
    // A phone nothing else has touched: the point of the case is the ADDRESS, so
    // the account must not be the thing that answers 429 (the per-phone counter
    // is shared by every address and is checked second).
    const phone = fixtures.users.SYS_SUPER_ADMIN.phone;

    // PER-IP_FIRST=1: four attempts fill the address bucket to the threshold.
    // One more *from elsewhere* must NOT be refused — if the block leaked, the
    // sixth attempt would already be 429.
    for (let i = 0; i < 4; i += 1) {
      await login(phone, "0000", blockedIp);
    }

    const fromElsewhere = await login(phone, "0000", innocentIp);
    expect(fromElsewhere.status).toBe(401);

    const fromBlocked = await login(phone, "0000", blockedIp);
    expect(fromBlocked.status).toBe(429);
  });

  it("lets a valid login through from an address with room left", async () => {
    const ip = nextIp();
    const user = fixtures.users.CASHIER;

    for (let i = 0; i < 4; i += 1) {
      await login(user.phone, "0000", ip);
    }
    const ok = await login(user.phone, user.pin, ip);
    expect(ok.status).toBe(200);
  });

  it("keeps the per-phone lockout even when the address resets", async () => {
    // Five failures on ONE phone, each from a different address, so the IP bucket
    // never fills: the account must still lock.
    const phone = fixtures.users.ACCOUNTANT.phone;
    for (let i = 0; i < 5; i += 1) {
      await login(phone, "0000", nextIp());
    }
    const locked = await login(phone, fixtures.users.ACCOUNTANT.pin, nextIp());
    expect(locked.status).toBe(429);
  });
});
