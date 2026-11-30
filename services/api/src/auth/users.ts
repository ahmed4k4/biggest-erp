import bcrypt from "bcryptjs";
import type { Sql } from "../db/client";

/**
 * User lookup + credential verification.
 *
 * These run through `withSystem` because at login the tenant is not yet known —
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
 * Verify a 4-digit PIN against the stored bcrypt hash.
 *
 * `bcryptjs.compareSync` is deliberately synchronous and constant-time in the
 * comparison step; the hash cost (4 in the seed, D-27) is what keeps it quick.
 * An unknown user is compared against a dummy hash so a login attempt costs the
 * same whether or not the phone exists (D-49: no user enumeration).
 */
const DUMMY_HASH = "$2a$04$abcdefghijklmnopqrstuuJ8Z0m2aq1dH0iKM3nJ0fM5aPZfJ0e0u";

export function verifyPin(pin: string, hash: string | null): boolean {
  if (!hash) {
    bcrypt.compareSync(pin, DUMMY_HASH);
    return false;
  }
  try {
    return bcrypt.compareSync(pin, hash);
  } catch {
    return false;
  }
}
