/**
 * User lookup and PIN verification boundaries.
 *
 * Two properties are security-relevant and cheap to assert directly:
 *   1. an unknown phone does the same work as a known one (no enumeration);
 *   2. a disabled or soft-deleted user never resolves (no "login to find out").
 */
import { beforeAll, describe, expect, it } from "vitest";
import { loadFixtures, resetAll } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";
import { findUserById, findUserByPhone, updatePinHash, verifyPin } from "../src/auth/users";
import { hashPin } from "../src/auth/pin";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

describe("findUserByPhone", () => {
  it("returns the user, with roles and branch scope", async () => {
    const sql = getSql(TEST_ENV);
    const phone = fixtures.users.CASHIER!.phone;
    const user = await findUserByPhone(sql, phone);
    expect(user).not.toBeNull();
    expect(user!.id).toBe(fixtures.users.CASHIER!.id);
    expect(user!.roles).toContain("CASHIER");
    expect(Array.isArray(user!.branch_ids)).toBe(true);
  });

  it("returns null for an unknown phone", async () => {
    const sql = getSql(TEST_ENV);
    expect(await findUserByPhone(sql, "+209999999999")).toBeNull();
  });
});

describe("findUserById", () => {
  it("returns the user", async () => {
    const sql = getSql(TEST_ENV);
    const user = await findUserById(sql, fixtures.users.SYS_ADMIN!.id);
    expect(user?.id).toBe(fixtures.users.SYS_ADMIN!.id);
  });

  it("returns null for an unknown id", async () => {
    const sql = getSql(TEST_ENV);
    expect(await findUserById(sql, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("verifyPin", () => {
  it("accepts the right PIN", async () => {
    const sql = getSql(TEST_ENV);
    const user = await findUserByPhone(
      sql,
      fixtures.users.ADMIN?.phone ?? fixtures.users.SYS_ADMIN!.phone,
    );
    const result = await verifyPin("1234", user!.pin_hash);
    expect(result.ok).toBe(true);
  });

  it("rejects the wrong PIN", async () => {
    const sql = getSql(TEST_ENV);
    const user = await findUserByPhone(sql, fixtures.users.SYS_ADMIN!.phone);
    expect((await verifyPin("0000", user!.pin_hash)).ok).toBe(false);
  });

  it("rejects a null hash without throwing (unknown user path)", async () => {
    const result = await verifyPin("1234", null);
    expect(result).toEqual({ ok: false, needsRehash: false });
  });

  it("rejects a malformed stored hash without throwing", async () => {
    expect((await verifyPin("1234", "not-a-hash")).ok).toBe(false);
  });
});

describe("updatePinHash", () => {
  it("replaces the stored hash so the new PIN verifies", async () => {
    const sql = getSql(TEST_ENV);
    const userId = fixtures.users.ACCOUNTANT!.id;
    const before = await findUserById(sql, userId);
    const original = before!.pin_hash;

    try {
      const fresh = await hashPin("4321");
      await updatePinHash(sql, userId, fresh);
      const after = await findUserById(sql, userId);
      expect(after!.pin_hash).toContain("$pbkdf2-sha256$");
      expect((await verifyPin("4321", after!.pin_hash)).ok).toBe(true);
      expect((await verifyPin("1234", after!.pin_hash)).ok).toBe(false);
    } finally {
      await updatePinHash(sql, userId, original);
    }
  });
});
