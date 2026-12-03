/**
 * Brute-force lockout — 5 failures per phone per 15 minutes (brief §6-C).
 *
 * This is the *primary* control protecting a 4-digit PIN (D-47), so it is tested
 * directly rather than only through a login request: the window boundary, the
 * KV and in-memory paths, and the reset-on-success behaviour each matter.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  checkLoginLimit,
  clearLoginFailures,
  recordLoginFailure,
  resetLoginLimits,
} from "../src/auth/brute-force";
import { MemoryKV } from "./setup";

const PHONE = "+201000000099";

describe("brute force — in-process backend", () => {
  beforeEach(() => resetLoginLimits());

  it("does not limit before five failures", async () => {
    for (let i = 0; i < 4; i++) await recordLoginFailure(undefined, PHONE);
    expect((await checkLoginLimit(undefined, PHONE)).limited).toBe(false);
  });

  it("locks out on the fifth failure", async () => {
    for (let i = 0; i < 5; i++) await recordLoginFailure(undefined, PHONE);
    const result = await checkLoginLimit(undefined, PHONE);
    expect(result.limited).toBe(true);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
    expect(result.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
  });

  it("does not limit a different phone", async () => {
    for (let i = 0; i < 5; i++) await recordLoginFailure(undefined, PHONE);
    expect((await checkLoginLimit(undefined, "+201000000098")).limited).toBe(false);
  });

  it("expires the window and starts counting again", async () => {
    const start = 1_000_000;
    for (let i = 0; i < 5; i++) await recordLoginFailure(undefined, PHONE, start);
    expect((await checkLoginLimit(undefined, PHONE, start)).limited).toBe(true);

    const afterWindow = start + 15 * 60 * 1000 + 1;
    expect((await checkLoginLimit(undefined, PHONE, afterWindow)).limited).toBe(false);
    // One new failure after the window is a fresh count of 1.
    await recordLoginFailure(undefined, PHONE, afterWindow);
    expect((await checkLoginLimit(undefined, PHONE, afterWindow)).limited).toBe(false);
  });

  it("clears failures after a successful login", async () => {
    for (let i = 0; i < 5; i++) await recordLoginFailure(undefined, PHONE);
    await clearLoginFailures(undefined, PHONE);
    expect((await checkLoginLimit(undefined, PHONE)).limited).toBe(false);
  });
});

describe("brute force — KV backend", () => {
  let kv: MemoryKV;

  beforeEach(() => {
    kv = new MemoryKV();
  });

  it("writes a TTL bound counter", async () => {
    await recordLoginFailure(kv, PHONE);
    const raw = await kv.get(`login:fail:${PHONE}`);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).count).toBe(1);
  });

  it("locks out on the fifth failure", async () => {
    for (let i = 0; i < 5; i++) await recordLoginFailure(kv, PHONE);
    const result = await checkLoginLimit(kv, PHONE);
    expect(result.limited).toBe(true);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("does not limit an unknown phone", async () => {
    expect((await checkLoginLimit(kv, PHONE)).limited).toBe(false);
  });

  it("resets a bucket whose window has passed", async () => {
    const start = 5_000_000;
    for (let i = 0; i < 5; i++) await recordLoginFailure(kv, PHONE, start);
    const later = start + 15 * 60 * 1000 + 1;
    await recordLoginFailure(kv, PHONE, later);
    expect((await checkLoginLimit(kv, PHONE, later)).limited).toBe(false);
  });

  it("deletes the counter on success", async () => {
    await recordLoginFailure(kv, PHONE);
    await clearLoginFailures(kv, PHONE);
    expect(await kv.get(`login:fail:${PHONE}`)).toBeNull();
  });
});
