/**
 * PIN hashing — PBKDF2-SHA256 via WebCrypto (D-47).
 *
 * ## Why not argon2id
 *
 * The original brief asked for argon2id. It cannot run here:
 *
 *   1. Cloudflare Workers caps CPU (10 ms free, 30 s paid) and the only
 *      Workers-compatible argon2 is a WASM build that costs ~100 ms per hash;
 *      the free tier cannot pay that.
 *   2. The one wasm package that bundles its binary (`argon2-browser`) branches
 *      on `process.versions.node` *before* consulting `loadArgon2WasmBinary`, so
 *      under Node/vitest — i.e. the test runner — it takes a disk-read path and
 *      throws. Tests would then exercise a different code path than production,
 *      which is exactly the class of bug this rebuild exists to remove.
 *
 * PBKDF2-SHA256 at **100 000 iterations** is the highest cost the platform
 * allows while staying inside the CPU budget, and it is a NIST-approved KDF
 * (SP 800-132). Both Workers and Node 20 expose it through `crypto.subtle`, so
 * the tested path *is* the deployed path.
 *
 * ## What is actually protecting a 4-digit PIN
 *
 * A 10 000-value space makes the hash cost a brake, not the control. The real
 * controls, in order:
 *
 *   1. **Server-side lockout** — 5 failures per phone per 15 minutes (§6).
 *   2. **A per-row random salt**, so one precomputation cannot serve many users.
 *   3. **Device binding** — a terminal authenticates as a device, not as a user.
 *
 * That is why a cheaper KDF than argon2id is defensible for a PIN while it would
 * not be for a password. Recorded as D-47.
 *
 * ## Format
 *
 *   $pbkdf2-sha256$<iterations>$<salt-b64url>$<derived-key-b64url>
 *
 * The algorithm prefix is what makes migration possible: legacy bcrypt hashes
 * (`$2a$`/`$2b$`/`$2y$`) from Phase 2 still verify, and `verifyPin` reports
 * `needsRehash` so the next successful login upgrades the row in place (D-47-b).
 */
import bcrypt from "bcryptjs";

/** 100 000 — the maximum Workers permits inside its CPU budget (D-47-a). */
export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const PREFIX = "$pbkdf2-sha256$";

export interface HashResult {
  hash: string;
  algo: "pbkdf2-sha256";
  iterations: number;
  salt: string;
}

export interface VerifyResult {
  ok: boolean;
  /** True when a valid but legacy hash should be upgraded on this login. */
  needsRehash: boolean;
}

const encoder = new TextEncoder();

function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array {
  const normalised = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalised.padEnd(Math.ceil(normalised.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Constant-time compare; a `===` loop leaks the matching-prefix length. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

async function derive(pin: string, salt: BufferSource, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin) as unknown as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/** Hash a PIN. Every call uses a fresh 16-byte salt, so equal PINs differ. */
export async function hashPin(pin: string): Promise<string> {
  if (!pin) throw new Error("hashPin: PIN must not be empty");
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derive(pin, salt, PBKDF2_ITERATIONS);
  return `${PREFIX}${PBKDF2_ITERATIONS}$${toBase64url(salt)}$${toBase64url(derived)}`;
}

/** Classify a stored hash without attempting to verify it. */
export function describeAlgo(stored: string): "pbkdf2" | "bcrypt" | "unknown" {
  if (stored.startsWith(PREFIX)) return "pbkdf2";
  if (/^\$2[aby]\$/.test(stored)) return "bcrypt";
  return "unknown";
}

interface ParsedPbkdf2 {
  iterations: number;
  /** Raw salt bytes; consumed only as a `BufferSource` by `deriveBits`. */
  salt: Uint8Array;
  key: Uint8Array;
}

function parsePbkdf2(stored: string): ParsedPbkdf2 | null {
  const parts = stored.split("$").filter(Boolean); // ["pbkdf2-sha256","100000","salt","key"]
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return null;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return null;
  try {
    return {
      iterations,
      salt: fromBase64url(parts[2] as string),
      key: fromBase64url(parts[3] as string),
    };
  } catch {
    return null;
  }
}

/**
 * Verify a PIN against a stored hash.
 *
 * Never throws for bad input: an empty or unknown-format hash is simply
 * `{ ok: false }`. A verifier that throws on a malformed row turns a data
 * problem into a 500, and a 500 is a louder signal to an attacker than a 401.
 */
export async function verifyPin(pin: string, stored: string): Promise<VerifyResult> {
  if (!pin || !stored) return { ok: false, needsRehash: false };

  const algo = describeAlgo(stored);

  if (algo === "pbkdf2") {
    const parsed = parsePbkdf2(stored);
    if (!parsed) return { ok: false, needsRehash: false };
    const derived = await derive(pin, parsed.salt as unknown as BufferSource, parsed.iterations);
    if (!timingSafeEqual(derived, parsed.key)) return { ok: false, needsRehash: false };
    // A valid hash below the current cost is upgraded (D-47-b).
    return { ok: true, needsRehash: parsed.iterations < PBKDF2_ITERATIONS };
  }

  if (algo === "bcrypt") {
    // bcryptjs returns false for a wrong PIN; it throws only on a malformed hash.
    let ok = false;
    try {
      ok = await bcrypt.compare(pin, stored);
    } catch {
      return { ok: false, needsRehash: false };
    }
    return { ok, needsRehash: ok };
  }

  // D-47-c: a plaintext PIN is never a stored hash. Refuse it rather than ever
  // doing a string comparison against it.
  return { ok: false, needsRehash: false };
}
