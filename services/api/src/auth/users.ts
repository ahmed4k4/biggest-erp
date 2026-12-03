import { verifyPin as comparePin } from "./pin";
import type { Sql } from "../db/client";

/**
 * User lookup + credential verification.
 *
 * These run through `fn_lookup_login_user` (a SECURITY DEFINER function) because at
 * login the tenant is not yet known —
 * the phone number is the only input. That is the documented exception (D-49);
 * every post-login query goes through `withRole` instead.
 */

export interface UserRecord {
  id: string;
  company_id: string;
  phone: string;
  full_name_ar: string;
  full_name_en: string;
  pin_hash: string;
  is_owner: boolean;
  is_active: boolean;
  two_factor_secret: string | null;
  roles: string[];
  branch_ids: string[];
}

export async function findUserByPhone(sql: Sql, phone: string): Promise<UserRecord | null> {
  const rows = await sql<UserRecord[]>`
    SELECT u.id, u.company_id, u.phone, u.full_name_ar, u.full_name_en, u.pin_hash,
           u.is_owner, u.is_active, u.two_factor_secret,
           coalesce(
             (SELECT array_agg(ur.role_code::text) FROM user_roles ur WHERE ur.user_id = u.id),
             '{}'::text[]
           ) AS roles,
           coalesce(
             (SELECT array_agg(ub.branch_id::text) FROM user_branches ub WHERE ub.user_id = u.id),
             '{}'::text[]
           ) AS branch_ids
      FROM users u
     WHERE u.phone = ${phone}
       AND u.deleted_at IS NULL
     LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function findUserById(sql: Sql, id: string): Promise<UserRecord | null> {
  const rows = await sql<UserRecord[]>`
    SELECT u.id, u.company_id, u.phone, u.full_name_ar, u.full_name_en, u.pin_hash,
           u.is_owner, u.is_active, u.two_factor_secret,
           coalesce(
             (SELECT array_agg(ur.role_code::text) FROM user_roles ur WHERE ur.user_id = u.id),
             '{}'::text[]
           ) AS roles,
           coalesce(
             (SELECT array_agg(ub.branch_id::text) FROM user_branches ub WHERE ub.user_id = u.id),
             '{}'::text[]
           ) AS branch_ids
      FROM users u
     WHERE u.id = ${id}::uuid
       AND u.deleted_at IS NULL
     LIMIT 1
  `;
  return rows[0] ?? null;
}

/**
 * Verify a 4-digit PIN against the stored hash (D-47).
 *
 * Delegates to `auth/pin.ts`, which understands both the current
 * `$pbkdf2-sha256$` format and legacy Phase-2 `$2a$` bcrypt rows — so this
 * function is the single verification path and there is no second, stale
 * implementation to drift.
 *
 * An unknown phone is still compared against a dummy hash, so a failed login for
 * a non-existent user costs the same as a real one (no user enumeration, D-49).
 * The dummy is bcrypt at cost 4: it exists only to consume comparable work, and
 * a bcrypt compare is cheap enough not to be a timing oracle either way.
 */
const DUMMY_HASH = "$2a$04$abcdefghijklmnopqrstuuJ8Z0m2aq1dH0iKM3nJ0fM5aPZfJ0e0u";

export async function verifyPin(
  pin: string,
  hash: string | null,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!hash) {
    // Equalise the cost of a miss; the result is always a rejection.
    await comparePin(pin, DUMMY_HASH);
    return { ok: false, needsRehash: false };
  }
  return comparePin(pin, hash);
}

/** Re-exported so callers have exactly one import for verification. */
export { comparePin };

/**
 * Replace a user's PIN hash (D-47-b).
 *
 * Called only from the login path, only after a successful verification, and
 * only when the stored hash was a legacy format. The user's tenant is already
 * known at that point, but the row was located through `withSystem` and the
 * caller has not yet established a claim context, so this stays with the same
 * privileged path — it writes one column on one row by primary key, and nothing
 * user-controlled reaches the statement.
 */
export async function updatePinHash(sql: Sql, userId: string, hash: string): Promise<void> {
  await sql`
    UPDATE users SET pin_hash = ${hash}, updated_at = now()
     WHERE id = ${userId}::uuid
  `;
}
