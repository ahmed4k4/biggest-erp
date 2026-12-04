import { pbkdf2 as nodePbkdf2, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

/**
 * Offline PIN verification.
 *
 * ## Why this is a copy and not an import
 *
 * The API's `auth/pin.ts` hashes with PBKDF2-SHA256 at 100 000 iterations (D-47)
 * and is the *authority*. A branch agent cannot import it: that module reaches for
 * `crypto.subtle` and `btoa`, and pulling the whole API package into an Electron
 * build for two functions would drag the Worker stack along with it.
 *
 * So the **format** is the contract, not the module:
 *
 *     $pbkdf2-sha256$<iterations>$<salt-b64url>$<derived-key-b64url>
 *
 * That string is synced with the user row, and this file verifies it with Node's
 * own `pbkdf2`, which is the same primitive underneath. A hash produced by the API
 * verifies here and vice versa; `tests/pin.test.ts` round-trips one to prove it.
 *
 * ## What this deliberately does NOT accept
 *
 * A legacy bcrypt row (`$2a$…`). A branch has no way to upgrade it offline — the
 * rehash has to happen on the server — so the login is refused with a message
 * telling the cashier to sign in once with a connection. Silently accepting an
 * unverifiable format would be worse than a clear refusal.
 */

const PREFIX = "$pbkdf2-sha256$";
const KEY_BYTES = 32;
const pbkdf2 = promisify(nodePbkdf2);

function fromBase64url(text: string): Buffer {
  return Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export type PinFormat = "pbkdf2" | "bcrypt" | "unknown";

export function describePinFormat(stored: string): PinFormat {
  if (stored.startsWith(PREFIX)) return "pbkdf2";
  if (/^\$2[aby]\$/.test(stored)) return "bcrypt";
  return "unknown";
}

export interface PinResult {
  ok: boolean;
  /** Why it failed, in words a cashier can act on. Empty when `ok`. */
  reason: "" | "EMPTY" | "UNSUPPORTED_FORMAT" | "MISMATCH";
}

/**
 * Verify a PIN against a stored hash. Never throws: a malformed row is a
 * `MISMATCH`, because a 500-shaped failure at the till tells the cashier nothing
 * and tells an attacker that the row exists.
 */
export async function verifyPin(pin: string, stored: string): Promise<PinResult> {
  if (!pin || !stored) return { ok: false, reason: "EMPTY" };

  const parts = stored.split("$").filter(Boolean); // ["pbkdf2-sha256","100000","salt","key"]
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") {
    const format = describePinFormat(stored);
    return {
      ok: false,
      reason: format === "bcrypt" ? "UNSUPPORTED_FORMAT" : "MISMATCH",
    };
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return { ok: false, reason: "MISMATCH" };

  const salt = fromBase64url(parts[2] as string);
  const expected = fromBase64url(parts[3] as string);
  if (expected.length !== KEY_BYTES) return { ok: false, reason: "MISMATCH" };

  const derived = (await pbkdf2(pin, salt, iterations, KEY_BYTES, "sha256")) as Buffer;
  return derived.length === expected.length && timingSafeEqual(derived, expected)
    ? { ok: true, reason: "" }
    : { ok: false, reason: "MISMATCH" };
}

/** Produced here only for tests and the first-run setup; the server mints real ones. */
export async function hashPinForTest(pin: string, iterations = 100_000): Promise<string> {
  const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  const derived = (await pbkdf2(pin, salt, iterations, KEY_BYTES, "sha256")) as Buffer;
  const b64url = (b: Buffer) =>
    b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${PREFIX}${iterations}$${b64url(salt)}$${b64url(derived)}`;
}
