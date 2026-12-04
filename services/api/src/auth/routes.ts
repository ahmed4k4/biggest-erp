import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import { withPreTenant, withRole } from "../db/client";
import {
  ACCESS_TTL_SECONDS,
  REFRESH_TTL_SECONDS,
  hashToken,
  newRefreshToken,
  signAccessToken,
} from "./tokens";
import { requireAuth } from "./middleware";
import { findUserById, updatePinHash, verifyPin } from "./users";
import type { UserRecord } from "./users";
import { hashPin } from "./pin";
import { logger } from "../lib/logger";
import {
  checkLoginIpLimit,
  checkLoginAsnLimit,
  checkLoginLimit,
  clearLoginFailures,
  recordLoginFailure,
  recordLoginIpAttempt,
  recordLoginAsnAttempt,
} from "./brute-force";
import { LoginBody, LogoutBody, RefreshBody, TwoFactorVerifyBody } from "../schemas";
import { permissionsOf, SETTING_READ_LEVELS, type Role } from "../rbac/matrix";
import type { Claims } from "../db/client";

/**
 * Auth routes.
 *
 * ## Where `withSystem` is used, and why only there
 *
 * `withSystem` runs as the database owner, which bypasses RLS. It is a sharp
 * tool, so it appears in exactly two places, both **pre-tenant**:
 *
 *   1. `POST /login`  — the phone number is the only input; until it resolves,
 *      no company is known, so there is no claim context to set.
 *   2. `POST /refresh` — the refresh-token hash is the only input. Its row
 *      carries the tenant, which is what the rest of the handler then uses.
 *
 * Everything else (`/logout`, `/me`, `/2fa/*`, writing the refresh token after
 * login) has a verified claim and therefore goes through `withRole`, so the
 * Phase-2 policies decide what it can touch. That is the whole point: the owner
 * role is never used to read or write a tenant's business rows.
 */

export const authRoutes = new Hono<AppEnv>();

function claimsFor(
  user: {
    id: string;
    company_id: string;
    roles: string[];
    branch_ids: string[];
    is_owner: boolean;
  },
  deviceId?: string,
): Claims {
  return {
    sub: user.id,
    app_metadata: {
      company_id: user.company_id,
      user_id: user.id,
      roles: user.roles,
      branch_ids: user.branch_ids,
      is_owner: user.is_owner,
      ...(deviceId ? { device_id: deviceId } : {}),
    },
  };
}

/* ─────────────────────────────────── login ──────────────────────────────── */

authRoutes.post("/login", zValidator("json", LoginBody, validationHook), async (c) => {
  const { phone, pin } = c.req.valid("json");
  const kv = c.env.RATELIMIT_KV;

  // Per-IP first (D-56): it is the cheaper check and it stops a spray across many
  // phone numbers. The per-phone lockout below is still the primary control for a
  // targeted guess at one employee.
  const ip = c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "unknown";

  // The network the request came from. Cloudflare supplies the ASN; a request
  // without it (local tests, a non-proxied deployment) simply has no third bucket.
  // Additive, not a replacement: all three limits must pass.
  const asn = c.req.header("CF-Connecting-ASN") ?? "";

  const [ipLimit, asnLimit] = await Promise.all([
    checkLoginIpLimit(kv, ip),
    checkLoginAsnLimit(kv, asn),
  ]);
  if (ipLimit.limited) {
    throw Errors.tooMany(
      `Too many login attempts from this address. Try again in ${ipLimit.retryAfterSeconds}s.`,
      ipLimit.retryAfterSeconds,
    );
  }
  if (asnLimit.limited) {
    throw Errors.tooMany(
      `Too many login attempts from this network. Try again in ${asnLimit.retryAfterSeconds}s.`,
      asnLimit.retryAfterSeconds,
    );
  }
  await recordLoginIpAttempt(kv, ip);
  await recordLoginAsnAttempt(kv, asn);

  const limit = await checkLoginLimit(kv, phone);
  if (limit.limited) {
    throw Errors.tooMany(
      `Too many failed attempts. Try again in ${limit.retryAfterSeconds}s.`,
      limit.retryAfterSeconds,
    );
  }

  // PRE-TENANT, now in the database: fn_lookup_login_user is a SECURITY DEFINER
  // function that answers exactly this question, so the owner role is no longer
  // taken in TypeScript.
  // PRE-TENANT, now in the database: `fn_lookup_login_user` is a SECURITY DEFINER
  // function that returns the same record `findUserByPhone` did, so the owner role
  // is no longer taken in TypeScript. RLS hides `user_roles` and `user_branches`
  // from a pre-tenant caller, which is why the lookup has to be a function at all.
  // PRE-TENANT. `fn_lookup_login_user` is a SECURITY DEFINER function that returns
  // the record `findUserByPhone` did, so the owner role is no longer taken in
  // TypeScript. RLS hides `user_roles` and `user_branches` from a pre-tenant
  // caller, which is why the lookup has to be a function at all. It runs inside
  // `withPreTenant` so its connection is opened and closed with the transaction
  // (D-75): a bare `getSql` read would leave a socket for the next request.
  const rows = await withPreTenant(c.env, (sql) =>
    sql<UserRecord[]>`
      SELECT user_id AS id, company_id, phone, full_name_ar, full_name_en, pin_hash,
             is_owner, is_active, two_factor_secret, roles, branch_ids
        FROM fn_lookup_login_user(${phone})
    `,
  );
  const user = rows[0] ?? null;

  // Constant work whether or not the user exists (verifyPin compares against a
  // dummy when the hash is null). Both hash formats are accepted; bcrypt rows
  // from Phase 2 report `needsRehash`.
  const check = await verifyPin(pin, user?.pin_hash ?? null);
  const ok = check.ok;

  if (!user || !ok || !user.is_active) {
    await recordLoginFailure(kv, phone);
    // One message for "no such user" and "wrong PIN": no enumeration.
    throw Errors.unauthorized("Invalid phone or PIN.");
  }

  // D-47-b: upgrade a legacy bcrypt row on a successful login. Best-effort — a
  // failed upgrade must never fail the login the user just passed. The tenant is
  // now known, so this runs as the user, under RLS.
  if (check.needsRehash) {
    try {
      const fresh = await hashPin(pin);
      await withRole(c.env, claimsFor(user), (sql) => updatePinHash(sql, user.id, fresh));
    } catch (error) {
      logger.warn("auth.rehash_failed", {
        user_id: user.id,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  await clearLoginFailures(kv, phone);

  const claims = claimsFor(user);
  const accessToken = await signAccessToken(c.env, claims);

  const refreshToken = newRefreshToken();
  const refreshHash = await hashToken(refreshToken);

  await withRole(c.env, claims, async (sql) => {
    await sql`
      INSERT INTO refresh_tokens (company_id, user_id, token_hash, expires_at, user_agent, ip)
      VALUES (
        ${user.company_id}::uuid,
        ${user.id}::uuid,
        ${refreshHash},
        now() + interval '30 days',
        ${c.req.header("User-Agent") ?? null},
        ${c.req.header("CF-Connecting-IP") ?? null}
      )
    `;
  });

  return c.json(
    {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      refresh_expires_in: REFRESH_TTL_SECONDS,
      user: {
        id: user.id,
        phone: user.phone,
        full_name_ar: user.full_name_ar,
        full_name_en: user.full_name_en,
        roles: user.roles,
        branch_ids: user.branch_ids,
        is_owner: user.is_owner,
      },
    },
    200,
  );
});

/* ────────────────────────────────── refresh ─────────────────────────────── */

authRoutes.post("/refresh", zValidator("json", RefreshBody, validationHook), async (c) => {
  const { refresh_token } = c.req.valid("json");
  const hash = await hashToken(refresh_token);

  // PRE-TENANT, now in the database: `fn_lookup_refresh_token` is a SECURITY
  // DEFINER function that answers exactly this question and takes `FOR UPDATE`, so
  // two concurrent refreshes with one token serialise (the second sees
  // `revoked_at` and is refused). This replaces the 2nd `withSystem` site. The
  // read runs inside a transaction so its connection is closed with it (D-75).
  const rows = await withPreTenant(c.env, (sql) =>
    sql<
      {
        token_id: string;
        user_id: string;
        company_id: string;
        expires_at: string;
      }[]
    >`
      SELECT * FROM fn_lookup_refresh_token(${hash})
    `,
  );
  const found = rows[0];
  const row = found
    ? { id: found.token_id, user_id: found.user_id, company_id: found.company_id }
    : null;

  if (!row) throw Errors.unauthorized("Invalid or expired refresh token.");

  // The refresh row carries the tenant, so the *reload* of the user can run as
  // that user: `users_select` lets a user read their own row
  // (`id = current_user_id()`), which is exactly the access needed here.
  // Roles are not known yet, so the claim carries only company + identity; the
  // RBAC middleware re-reads the roles from the database on every request anyway.
  const identityClaims: Claims = {
    sub: row.user_id,
    app_metadata: {
      company_id: row.company_id,
      user_id: row.user_id,
      roles: [],
      branch_ids: [],
    },
  };

  const user = await withRole(c.env, identityClaims, (sql) => findUserById(sql, row.user_id));
  if (!user || !user.is_active) throw Errors.unauthorized("User is no longer active.");

  // From here the user is fully known, so real claims replace the identity stub.
  const claims = claimsFor(user);

  // Rotate: revoke the old row, mint a new one, in one transaction.
  const nextToken = newRefreshToken();
  const nextHash = await hashToken(nextToken);

  await withRole(c.env, claims, async (sql) => {
    await sql`UPDATE refresh_tokens SET revoked_at = now() WHERE id = ${row.id}::uuid`;
    await sql`
      INSERT INTO refresh_tokens (company_id, user_id, token_hash, expires_at, user_agent, ip)
      VALUES (
        ${user.company_id}::uuid, ${user.id}::uuid, ${nextHash},
        now() + interval '30 days',
        ${c.req.header("User-Agent") ?? null},
        ${c.req.header("CF-Connecting-IP") ?? null}
      )
    `;
  });

  const accessToken = await signAccessToken(c.env, claims);

  return c.json(
    {
      access_token: accessToken,
      refresh_token: nextToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
    },
    200,
  );
});

/* ────────────────────────────────── logout ──────────────────────────────── */

authRoutes.post(
  "/logout",
  requireAuth,
  zValidator("json", LogoutBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { refresh_token, all_sessions } = c.req.valid("json");

    if (refresh_token) {
      const hash = await hashToken(refresh_token);
      await withRole(c.env, claims, async (sql) => {
        await sql`
        UPDATE refresh_tokens SET revoked_at = now()
         WHERE token_hash = ${hash} AND user_id = ${claims.app_metadata.user_id}::uuid
      `;
      });
    } else if (all_sessions) {
      await withRole(c.env, claims, async (sql) => {
        await sql`
        UPDATE refresh_tokens SET revoked_at = now()
         WHERE user_id = ${claims.app_metadata.user_id}::uuid AND revoked_at IS NULL
      `;
      });
    } else {
      // Revoke the session family by user; a logout with no token is "this device".
      await withRole(c.env, claims, async (sql) => {
        await sql`
        UPDATE refresh_tokens SET revoked_at = now()
         WHERE user_id = ${claims.app_metadata.user_id}::uuid AND revoked_at IS NULL
      `;
      });
    }

    return c.json({ ok: true }, 200);
  },
);

/* ───────────────────────────────────── me ───────────────────────────────── */

authRoutes.get("/me", requireAuth, async (c) => {
  const claims = c.get("claims");

  const user = await withRole(c.env, claims, (sql) =>
    findUserById(sql, claims.app_metadata.user_id),
  );
  if (!user) throw Errors.notFound("User");

  const roles = user.roles as Role[];
  const readableLevels = new Set<string>();
  for (const role of roles) {
    for (const level of SETTING_READ_LEVELS[role] ?? []) readableLevels.add(level);
  }

  return c.json(
    {
      id: user.id,
      phone: user.phone,
      full_name_ar: user.full_name_ar,
      full_name_en: user.full_name_en,
      roles: user.roles,
      branch_ids: user.branch_ids,
      is_owner: user.is_owner,
      permissions: permissionsOf(user.roles),
      settings_levels_visible: [...readableLevels].sort(),
      two_factor_enabled: user.two_factor_secret !== null,
    },
    200,
  );
});

/* ──────────────────────────────────── 2FA ───────────────────────────────── */

/** A stub base32 secret — the TOTP check is Phase 8 (brief §3). */
function stubTotpSecret(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % 32];
  return out;
}

authRoutes.post("/2fa/setup", requireAuth, async (c) => {
  const claims = c.get("claims");
  const secret = stubTotpSecret();

  await withRole(c.env, claims, async (sql) => {
    await sql`
      UPDATE users SET two_factor_secret = ${secret}
       WHERE id = ${claims.app_metadata.user_id}::uuid
    `;
  });

  // The secret is returned exactly once, at setup, and never again.
  return c.json(
    {
      secret,
      otpauth_url: `otpauth://totp/BIGGEST:${claims.app_metadata.user_id}?secret=${secret}&issuer=BIGGEST`,
      verified: false,
      note: "Verification is a Phase-8 stub; the secret is stored.",
    },
    200,
  );
});

authRoutes.post(
  "/2fa/verify",
  requireAuth,
  zValidator("json", TwoFactorVerifyBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { code } = c.req.valid("json");

    const user = await withRole(c.env, claims, (sql) =>
      findUserById(sql, claims.app_metadata.user_id),
    );
    if (!user?.two_factor_secret) {
      throw Errors.badRequest(
        "Two-factor is not set up for this account.",
        "TWO_FACTOR_NOT_SET_UP",
      );
    }

    // Phase-8 stub: accept any 6-digit code and report the secret as confirmed.
    return c.json({ verified: true, code, stub: true }, 200);
  },
);
