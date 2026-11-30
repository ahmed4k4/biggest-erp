/**
 * PIN hashing — D-47.
 *
 * These tests pin the behaviour the login path depends on:
 *   - the storage format never changes silently (a format change orphans every
 *     existing hash);
 *   - a legacy bcrypt row still authenticates, and reports that it should be
 *     upgraded — which is the whole migration story for Phase 2 users;
 *   - a malformed or plaintext row is *rejected*, never compared.
 */
import { describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { PBKDF2_ITERATIONS, describeAlgo, hashPin, verifyPin } from "../src/auth/pin";

const PIN = "1234";

describe("pin — PBKDF2-SHA256 (D-47)", () => {
  it("hashPin produces the $pbkdf2-sha256$<iters>$<salt>$<key> format", async () => {
    const hash = await hashPin(PIN);
    expect(hash.startsWith("$pbkdf2-sha256$")).toBe(true);
    const parts = hash.split("$").filter(Boolean);
    expect(parts).toHaveLength(4);
    expect(Number(parts[1])).toBe(PBKDF2_ITERATIONS);
    // Salt 16 bytes / key 32 bytes → 22 and 43 base64url characters.
    expect(parts[2]!.length).toBeGreaterThanOrEqual(20);
    expect(parts[3]!.length).toBeGreaterThanOrEqual(40);
  });

  it("uses 100 000 iterations — the Workers ceiling (D-47-a)", () => {
    expect(PBKDF2_ITERATIONS).toBe(100_000);
  });

  it("verifyPin accepts the correct PIN (round-trip)", async () => {
    const hash = await hashPin(PIN);
    const result = await verifyPin(PIN, hash);
    expect(result.ok).toBe(true);
    expect(result.needsRehash).toBe(false);
  });

  it("verifyPin rejects a wrong PIN", async () => {
    const hash = await hashPin(PIN);
    const result = await verifyPin("9999", hash);
    expect(result.ok).toBe(false);
    expect(result.needsRehash).toBe(false);
  });

  it("verifyPin rejects an empty stored hash", async () => {
    expect(await verifyPin(PIN, "")).toEqual({ ok: false, needsRehash: false });
  });

  it("verifyPin rejects an empty PIN without touching the hash", async () => {
    const hash = await hashPin(PIN);
    expect(await verifyPin("", hash)).toEqual({ ok: false, needsRehash: false });
  });

  it("verifies a legacy bcrypt hash and asks for a rehash (D-47-b)", async () => {
    const legacy = bcrypt.hashSync(PIN, 4);
    const result = await verifyPin(PIN, legacy);
    expect(result.ok).toBe(true);
    expect(result.needsRehash).toBe(true);
  });

  it("rejects a wrong PIN against a legacy bcrypt hash, with no rehash flag", async () => {
    const legacy = bcrypt.hashSync(PIN, 4);
    const result = await verifyPin("0000", legacy);
    expect(result.ok).toBe(false);
    expect(result.needsRehash).toBe(false);
  });

  it("describeAlgo classifies pbkdf2, bcrypt and unknown", async () => {
    expect(describeAlgo(await hashPin(PIN))).toBe("pbkdf2");
    expect(describeAlgo(bcrypt.hashSync(PIN, 4))).toBe("bcrypt");
    expect(describeAlgo("1234")).toBe("unknown");
    expect(describeAlgo("")).toBe("unknown");
  });

  it("two hashes of the same PIN differ — the salt is random", async () => {
    const [a, b] = await Promise.all([hashPin(PIN), hashPin(PIN)]);
    expect(a).not.toBe(b);
    // Both still verify: the salt travels inside the string.
    expect((await verifyPin(PIN, a)).ok).toBe(true);
    expect((await verifyPin(PIN, b)).ok).toBe(true);
  });

  it("fails verification when the hash body is tampered with", async () => {
    const hash = await hashPin(PIN);
    const parts = hash.split("$");
    // Replace the derived key with a different, still well-formed key of the same
    // length. (Flipping a character is unreliable: base64url may end in a digit,
    // where an upper/lowercase swap is a no-op.)
    const key = parts[4]!;
    const first = key[0]!;
    const flippedKey = (first === "A" ? "B" : "A") + key.slice(1);
    const tampered = [...parts.slice(0, 4), flippedKey].join("$");
    expect(tampered).not.toBe(hash);
    expect((await verifyPin(PIN, tampered)).ok).toBe(false);
  });

  it("rejects a malformed pbkdf2 string rather than throwing", async () => {
    expect(await verifyPin(PIN, "$pbkdf2-sha256$notanumber$aa$bb")).toEqual({
      ok: false,
      needsRehash: false,
    });
    expect(await verifyPin(PIN, "$pbkdf2-sha256$100000$saltonly")).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it("treats a stored plaintext PIN as invalid (D-47-c)", async () => {
    expect(describeAlgo("1234")).toBe("unknown");
    expect(await verifyPin("1234", "1234")).toEqual({ ok: false, needsRehash: false });
  });

  it("hashPin completes well inside the request budget locally", async () => {
    const started = Date.now();
    await hashPin(PIN);
    // A generous ceiling: this is a sanity check that PBKDF2 runs on WebCrypto
    // at all, not a performance gate.
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("hashPin refuses an empty PIN", async () => {
    await expect(hashPin("")).rejects.toThrow(/must not be empty/);
  });
});
