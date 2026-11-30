import postgres from "postgres";
import type { Env } from "../env";
import { logger } from "../lib/logger";

/**
 * The database layer.
 *
 * **Every business query goes through `withRole`.** That is not a convention, it
 * is the security model (D-44): the Worker connects as a superuser-equivalent
 * (the migrations' owner role), and a superuser bypasses RLS. So each request
 * downgrades itself inside a transaction:
 *
 *   BEGIN;
 *     SET LOCAL ROLE authenticated;
 *     SELECT set_config('request.jwt.claims', '…', true);
 *     … user queries …            -- now evaluated by the Phase-2/3 policies
 *   COMMIT;
 *
 * `SET LOCAL` reverts at COMMIT, so a pooled connection can never carry one
 * request's role into the next. A query issued *outside* `withRole` runs as the
 * owner and sees every row — which is why the only other call site is
 * `withSystem`, reserved for genuinely cross-tenant work (device lookup by token
 * hash, where the identity is not yet known).
 */

export type Sql = ReturnType<typeof postgres>;

export interface Claims {
  sub: string;
  app_metadata: {
    company_id: string;
    user_id: string;
    roles: string[];
    branch_ids: string[];
    /** Present on a device token: the branch that device belongs to. */
    branch_id?: string;
    is_owner?: boolean;
    /** Present for device tokens. */
    device_id?: string;
  };
}

let cached: { url: string; sql: Sql } | null = null;

export function getSql(env: Env): Sql {
  if (cached && cached.url === env.DATABASE_URL) return cached.sql;

  const sql = postgres(env.DATABASE_URL, {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    // Workers has no `prepare` cache across isolates; postgres.js handles it.
    prepare: false,
    onnotice: () => {},
  });

  cached = { url: env.DATABASE_URL, sql };
  return sql;
}

/** For tests: drop the pooled client so a new DATABASE_URL takes effect. */
export async function resetSql(): Promise<void> {
  if (cached) {
    await cached.sql.end({ timeout: 5 }).catch(() => {});
    cached = null;
  }
}

/**
 * Run `fn` with the caller's RLS identity applied.
 *
 * The transaction is always closed — `finally` rolls back on a throw, so a
 * failed query cannot leave a half-applied batch or an open transaction behind.
 */
export async function withRole<T>(
  env: Env,
  claims: Claims,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  const sql = getSql(env);
  const started = Date.now();

  return sql.begin(async (tx) => {
    // The two setup statements must be fully applied before the business query.
    // postgres.js pipelines simple queries issued in the same tick, and an RLS
    // policy evaluated before the claims are visible rejects the row — found by
    // tests/api/sync.test.ts (attendance INSERT failed only when it was the first
    // statement in the transaction). `tx.unsafe` returns a promise per call, so
    // each `await` is a real round-trip.
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx.unsafe("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    // Force a round-trip so both statements are known-applied before the caller's
    // first query. postgres.js batches simple queries issued in the same tick, and
    // without this the first business query can be evaluated before the role and
    // claims take effect (found by tests/api/sync.test.ts).
    await tx.unsafe("SELECT 1");

    // A device policy depends on `is_device()` seeing the claim. Assert it once
    // per transaction in development so a silent NULL claim cannot masquerade as
    // an RLS rejection (see D-57).
    if (claims.app_metadata.device_id) {
      const probe = await tx.unsafe(
        "SELECT current_user AS u, current_setting('request.jwt.claims', true) AS c, is_device() AS d, app_device_branch() AS b",
      );
      const row = probe[0] as unknown as { u: string; c: string; d: boolean; b: string | null };
      logger.error("db.device_claim_probe", {
        is_device: row.d,
        device_branch_fn: row.b,
        claims_branch: claims.app_metadata.branch_id ?? null,
        claims_company: claims.app_metadata.company_id,
        setting_branch:
          (JSON.parse(row.c || "{}") as { app_metadata?: { branch_id?: string } }).app_metadata
            ?.branch_id ?? null,
      });
    }

    try {
      return await fn(tx as unknown as Sql);
    } finally {
      logger.debug("db.transaction", {
        duration_ms: Date.now() - started,
        user_id: claims.app_metadata.user_id,
        company_id: claims.app_metadata.company_id,
      });
    }
  }) as Promise<T>;
}

/**
 * System access — runs as the owner, bypassing RLS.
 *
 * Legitimate only where the tenant is not yet known: looking a user up by phone
 * at login, resolving a device by its token hash, and the seed bridge. Every
 * use is listed here so a reviewer can audit the bypasses by grepping for
 * `withSystem`.
 */
export async function withSystem<T>(env: Env, fn: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = getSql(env);
  return sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE postgres");
    return fn(tx as unknown as Sql);
  }) as Promise<T>;
}
