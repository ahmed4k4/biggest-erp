import postgres from "postgres";
import type { Bindings } from "../env";
/**
 * The database layer.
 *
 * **Every request-scoped query goes through `withRole`.** That is not a
 * convention, it is the security model (D-47): the Worker connects as the
 * database owner (`postgres`), and an owner bypasses RLS. So each request
 * downgrades itself inside a transaction:
 *
 *   BEGIN;
 *     SET LOCAL ROLE authenticated;
 *     SELECT set_config('request.jwt.claims', "<claims json>", true);
 *     … business queries …      -- evaluated by the Phase-2/3 policies
 *   COMMIT;
 *
 * `set_config(…, true)` and `SET LOCAL` are transaction-scoped, so a pooled
 * connection can never carry one request's identity into the next.
 *
 * Two functions exist, and the second one is deliberately small:
 *   - `withRole`     — the normal path for everything after login.
 *   - `withSystem`   — the *only* legitimate RLS bypass: resolving an identity
 *                      before it is known (device token hash at sync, phone at
 *                      login). Every call site is listed in DECISIONS D-49.
 */
export type Sql = postgres.Sql<Record<string, never>>;
/** Claims ride in the exact shape the Phase-2 policies read. */
export interface Claims {
  sub: string;
  app_metadata: {
    company_id: string;
    user_id: string;
    roles: string[];
    branch_ids: string[];
    /** Present on a device token: the branch the device belongs to. */
    branch_id?: string;
    /** Present on a device token. */
    device_id?: string;
    is_owner?: boolean;
  };
}
let cached: { url: string; sql: Sql } | null = null;
/**
 * Pool size. Read from `globalThis` rather than `process.env` so this module
 * typechecks under the Worker tsconfig (which has no Node types) while tests
 * can still tune it. Defaults to 5: enough for a single-isolate Worker.
 */
function poolSize(): number {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const raw = proc?.env?.API_DB_POOL;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 5;
}
export function getSql(env: Pick<Bindings, "DATABASE_URL">): Sql {
  if (cached && cached.url === env.DATABASE_URL) return cached.sql;
  const sql = postgres(env.DATABASE_URL, {
    max: poolSize(),
    idle_timeout: 20,
    connect_timeout: 10,
    // Workers has no cross-isolate prepared-statement cache.
    prepare: false,
    onnotice: () => {},
  });
  cached = { url: env.DATABASE_URL, sql };
  return sql;
}
/** Drop the pool (tests need a fresh URL; shutdown needs a clean close). */
export async function closeSql(): Promise<void> {
  if (cached) {
    await cached.sql.end({ timeout: 5 }).catch(() => {});
    cached = null;
  }
}

/** Alias used by the test harness between files. */
export const resetSql = closeSql;
/**
 * Run `fn` with the caller's RLS identity applied.
 *
 * The transaction is closed by postgres.js on both paths: it commits on resolve
 * and rolls back when `fn` throws — including a throw from `fn`'s own `finally`.
 * The wrapper only adds the error context (SQLSTATE + constraint), never a
 * second transaction.
 */
export async function withRole<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  const sql = getSql(env);
  // postgres.js serialises statements per transaction when they are awaited, so
  // the role and the claims are in place before the first business query. (A
  // previous implementation pipelined them and a device INSERT could be
  // evaluated against an empty claim — that is why the awaits are explicit.)
  return sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    const claimsJson = JSON.stringify(claims);
    await tx.unsafe("SELECT set_config('request.jwt.claims', $1, true)", [claimsJson]);
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    if (proc?.env?.SYNC_DIAG) {
      const probe = await tx.unsafe(
        "SELECT current_setting('request.jwt.claims', true) AS raw, is_device() AS dev, current_device_id() AS did, app_device_branch() AS br",
      );
      console.error("SYNC_DIAG", JSON.stringify({ sent: claimsJson, probe: probe[0] }));
    }
    return fn(tx as unknown as Sql);
  }) as Promise<T>;
}
/**
 * Owner-role access. **Bypasses RLS.** Use only where the tenant is unknown.
 *
 * Call sites (audited, D-49):
 *   1. `login`   — find the user by phone before a company is known.
 *   2. `refresh` — look the refresh-token hash up; the row carries the tenant.
 *   3. `devices` — resolve a device by token hash at sync start.
 *   4. `seed/test` — fixture loading, never reachable from an HTTP route.
 */
export async function withSystem<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  const sql = getSql(env);
  return sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE postgres");
    return fn(tx as unknown as Sql);
  }) as Promise<T>;
}
/** SQLSTATE + constraint name, for mapping a database error to an HTTP status. */
export interface DbError {
  code?: string;
  constraint_name?: string;
  detail?: string;
}
/** Extract the Postgres error fields without leaking the message to a client. */
export function dbErrorInfo(error: unknown): DbError {
  if (typeof error !== "object" || error === null) return {};
  const e = error as Record<string, unknown>;
  return {
    code: typeof e.code === "string" ? e.code : undefined,
    constraint_name: typeof e.constraint_name === "string" ? e.constraint_name : undefined,
    detail: typeof e.detail === "string" ? e.detail : undefined,
  };
}
