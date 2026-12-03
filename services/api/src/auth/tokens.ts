import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { Claims } from "../db/client";
import type { Env } from "../env";
/**
 * Tokens.
 *
 * Access token: HS256 JWT, 15 minutes, carrying `sub` and `app_metadata` in the
 * exact shape the RLS policies read (Phase-2 `current_app_metadata()`), so one
 * claims object drives both the HTTP layer and the database.
 *
 * Refresh token: 32 random bytes, base64url. Only its SHA-256 is stored, so a
 * database dump cannot be replayed as sessions. Rotation is enforced by
 * `refresh_tokens.revoked_at`.
 *
 * Everything uses WebCrypto (`crypto.getRandomValues`, `crypto.subtle`), which
 * exists on Workers and Node 20 alike — no `node:crypto`, so the module runs
 * unchanged in the worker and under vitest.
 */
const encoder = new TextEncoder();
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
function key(env: Env): Uint8Array {
  // A fresh array: a view over a SharedArrayBuffer is not a valid BufferSource
  // for SubtleCrypto on every runtime.
  return new Uint8Array(encoder.encode(env.JWT_SECRET));
}
export interface AccessClaims extends JWTPayload {
  sub: string;
  jti: string;
  app_metadata: Claims["app_metadata"];
}
function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64url(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
/** Cryptographically random, URL-safe. Default 32 bytes = 256 bits. */
export function randomToken(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return toBase64url(bytes);
}
/** SHA-256 of a token, hex. What is stored — never the token itself. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
/**
 * Constant-time string comparison.
 *
 * Used for refresh tokens and PIN hashes. A `===` compare returns as soon as two
 * bytes differ, which leaks the length of the matching prefix through timing.
 * Comparing every byte of an equal-length buffer does not.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export async function signAccessToken(env: Env, claims: Claims): Promise<string> {
  return new SignJWT({ app_metadata: claims.app_metadata })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .setJti(randomToken(16))
    .sign(key(env));
}
/** Verify signature, issuer, audience and expiry. Throws on any failure. */
export async function verifyAccessToken(env: Env, token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, key(env), {
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    algorithms: ["HS256"],
  });
  const meta = payload.app_metadata as Claims["app_metadata"] | undefined;
  if (!payload.sub || !meta?.company_id || !meta?.user_id) {
    throw new Error("Malformed token claims");
  }
  return payload as AccessClaims;
}
/** Base32 (RFC 4648, no padding) — the format every TOTP authenticator expects. */
export function toBase32(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
/** A 20-byte (160-bit) TOTP secret in the format an authenticator app imports. */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return toBase32(bytes);
}
/** Exported for tests only: round-trip a base64url token. */
export const __test = { toBase64url, fromBase64url };

/**
 * A fresh opaque refresh token: 32 bytes of CSPRNG output, base64url.
 *
 * The caller stores `hashToken(token)` in `refresh_tokens` and returns the raw
 * token exactly once — so a database dump cannot be replayed as live sessions.
 */
export function newRefreshToken(): string {
  return randomToken(32);
}

/**
 * A fresh device token for `POST /v1/devices` registration.
 *
 * Deliberately *not* a JWT: a device holds one opaque secret and the server looks
 * it up by hash, so rotation is one UPDATE and revocation is immediate — a JWT
 * would remain valid until it expired.
 */
export function newDeviceToken(): string {
  return randomToken(32);
}
