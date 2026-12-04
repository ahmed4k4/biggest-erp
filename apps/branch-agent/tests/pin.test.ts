import { describe, expect, it } from "vitest";
import { verifyPin, hashPinForTest, describePinFormat } from "../src/main/pin";

/**
 * Offline PIN verification.
 *
 * The point of these tests is **compatibility with the API's format**, not that
 * PBKDF2 works — Node ships that. A hash the server minted must verify here, or a
 * cashier is locked out of their own till the first time they go offline.
 */
describe("offline PIN", () => {
  it("verifies a PIN against a server-format hash", async () => {
    const stored = await hashPinForTest("1234", 1_000);
    expect(describePinFormat(stored)).toBe("pbkdf2");
    await expect(verifyPin("1234", stored)).resolves.toMatchObject({ ok: true });
  });

  it("rejects a wrong PIN without throwing", async () => {
    const stored = await hashPinForTest("1234", 1_000);
    const result = await verifyPin("9999", stored);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("MISMATCH");
  });

  it("verifies a hash made at the API's real 100,000 iterations", async () => {
    // This is the production count (D-47); it must work offline too.
    const stored = await hashPinForTest("4821", 100_000);
    await expect(verifyPin("4821", stored)).resolves.toMatchObject({ ok: true });
  });

  it("refuses a legacy bcrypt row with an actionable reason", async () => {
    const result = await verifyPin("1234", "$2a$10$abcdefghijklmnopqrstuv");
    expect(result.ok).toBe(false);
    // Not a mismatch: the cashier must be told to sign in online once.
    expect(result.reason).toBe("UNSUPPORTED_FORMAT");
  });

  it("treats a malformed hash as a mismatch, never an exception", async () => {
    await expect(verifyPin("1234", "$pbkdf2-sha256$abc")).resolves.toMatchObject({ ok: false });
    await expect(verifyPin("", "")).resolves.toMatchObject({ ok: false, reason: "EMPTY" });
  });
});
