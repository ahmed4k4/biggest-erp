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
 * Two functions exist as doors, and the second one is deliberately small:
 *   - `withRole`     — the normal path for everything after login.
 *   - `withSystem`   — the *only* legitimate RLS bypass: resolving an identity
 *                      before it is known (device token hash at sync, phone at
 *                      login). Every call site is listed in DECISIONS D-49.
 *   - `withPreTenant` — a `SECURITY DEFINER` lookup that takes no role at all, so
 *                      it inherits nothing a later statement could rely on.
 *
 * ## Why connections are per-transaction (D-75)
 *
 * Cloudflare binds every I/O object to the request that created it, and reusing a
 * socket opened by an earlier request fails with "Cannot perform I/O on behalf of a
 * different request" — intermittently, only under concurrency, and only in the real
 * runtime (a single-isolate test run is sequential and never shows it). So a client
 * here is created, used and **ended** inside one `BEGIN…COMMIT`; the doors above are
 * the only way in, and each closes it in `finally`.
 *
 * The cost is the TCP handshake per transaction. That is the accepted trade while no
 * connection proxy is available; Hyperdrive is where the pool belongs, and the day
 * one is bound, this is the single box to change (see `stream()`).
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
  const sql = createClient(env, poolSize());
  cached = { url: env.DATABASE_URL, sql };
  return sql;
}
/**
 * A NEW postgres.js client. `max` connections, none shared with any other client.
 *
 * Kept separate from the `getSql` singleton because a request-scoped transaction
 * must not share a client with another request: `end()` on a shared client would
 * tear down a connection a concurrent request is mid-query on (`CONNECTION_ENDED`).
 */
function createClient(env: Pick<Bindings, "DATABASE_URL">, max: number): Sql {
  return postgres(env.DATABASE_URL, {
    max,
    idle_timeout: 20,
    connect_timeout: 10,
    // Workers has no cross-isolate prepared-statement cache.
    prepare: false,
    onnotice: () => {},
  });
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
  // postgres.js serialises statements per transaction when they are awaited, so
  // the role and the claims are in place before the first business query. (A
  // previous implementation pipelined them and a device INSERT could be
  // evaluated against an empty claim — that is why the awaits are explicit.)
  return stream(env, async (sql) => {
    await sql.unsafe("SET LOCAL ROLE authenticated");
    await sql.unsafe("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    return fn(sql);
  });
}
/**
 * Owner-role access. **Bypasses RLS.** Use only where the tenant is unknown.
 *
 * Call sites (audited, D-49; extended by D-66):
 *   1. `login`      — find the user by phone before a company is known.
 *   2. `refresh`    — look the refresh-token hash up; the row carries the tenant.
 *   3. `devices`    — resolve a device by token hash at sync start.
 *   4. `storefront` — resolve a PUBLIC storefront token to its company before any
 *                     order row is written; the tenant is then pinned in a
 *                     transaction-local GUC (0025). There is no JWT on this path at
 *                     all, which is why the role cannot be `authenticated` yet.
 *   (5. `seed/test` — fixture loading, never reachable from an HTTP route.)
 */
export async function withSystem<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  return stream(env, async (sql) => {
    await sql.unsafe("SET LOCAL ROLE postgres");
    return fn(sql);
  });
}
/**
 * Run a PRE-TENANT lookup that takes no role.
 *
 * For a `SECURITY DEFINER` function that already answers exactly one question
 * (`fn_lookup_login_user`, `fn_lookup_refresh_token`). Deliberately sets NO role:
 * any later statement on this connection must not inherit one, which is stronger
 * than `withSystem` (whose whole point is the owner role) and is why login and
 * refresh do not count as owner-role sites. A plain query here would fail on RLS,
 * which is a good property — it cannot silently read the wrong tenant.
 */
export async function withPreTenant<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  return stream(env, fn);
}
/**
 * Run `fn` in ONE transaction on a connection that is opened and closed here.
 *
 * The only place a request-scoped client is created. A FRESH client (never the
 * shared `getSql` one) is used, so two concurrent requests cannot end each other's
 * connection; `end({ timeout: 5 })` in `finally` closes it on both paths — commit
 * and throw — so a request never leaves a socket for the next one to inherit
 * (D-75). An `end` failure is swallowed: the work has already committed or rolled
 * back, and a close error is not the caller's problem.
 */
async function stream<T>(
  env: Pick<Bindings, "DATABASE_URL">,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  // One transaction uses one connection; `max: 1` keeps a request to a single socket.
  const sql = createClient(env, 1);
  try {
    return (await sql.begin((tx) => fn(tx as unknown as Sql))) as T;
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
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
