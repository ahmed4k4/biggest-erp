import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { Claims } from "../db/client";
import type { Env } from "../env";

/**
 * Tokens.
 *
 * Access token: HS256 JWT, 15 minutes, carrying `sub` and `app_metadata` in the
 * exact shape the RLS policies read (Phase 2/3 `current_app_metadata()`), so the
 * same claims object drives both the HTTP layer and the database.
 *
 * Refresh token: 32 random bytes, base64url. Only its SHA-256 is stored, so a
 * leaked database dump cannot be used to mint sessions (D-48). Rotation is
 * enforced by `refresh_tokens.revoked_at`.
 *
 * Everything here uses WebCrypto (`crypto.getRandomValues`, `crypto.subtle`),
 * which exists on Workers and in Node 20 alike — no `node:crypto`, so the same
 * module runs in the worker and under vitest.
 */

const encoder = new TextEncoder();

function key(env: Env): Uint8Array {
  // Copy into a fresh array: `Uint8Array` over a SharedArrayBuffer is not a
  // valid `BufferSource` for SubtleCrypto on some runtimes.
  return new Uint8Array(encoder.encode(env.JWT_SECRET));
}

export interface AccessClaims extends JWTPayload {
  sub: string;
  jti: string;
  app_metadata: Claims["app_metadata"];
}

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

function randomBytesB64url(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function signAccessToken(env: Env, claims: Claims): Promise<string> {
  const jti = randomBytesB64url(16);
  return new SignJWT({ app_metadata: claims.app_metadata })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .setJti(jti)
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

/* ────────────────────────────── refresh tokens ─────────────────────────── */

export function newRefreshToken(): string {
  return randomBytesB64url(32);
}

/**
 * SHA-256 hex via WebCrypto. Constant-length output, so a `===` comparison of
 * two hashes leaks only their length — which is fixed — and never content.
 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** Device tokens use the same scheme. */
export function newDeviceToken(): string {
  return randomBytesB64url(32);
}
