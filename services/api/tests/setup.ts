/**
 * Test setup.
 *
 * Two responsibilities:
 *   1. Fail fast if the database is unreachable, with a message that says how to
 *      fix it, instead of 110 confusing failures.
 *   2. Provide a KV stub so the idempotency and rate-limit middleware exercise
 *      their KV path (the stronger one) rather than the in-process fallback.
 */
import { beforeEach, afterAll } from "vitest";
import { resetSql, getSql } from "../src/db/client";
import { parseEnv, type Env } from "../src/env";
import { setLogLevel } from "../src/lib/logger";

// The API logs one JSON line per request; useful in production, noise in a test
// report. Raise the bar to `error` so only real problems surface.
setLogLevel("error");

export const TEST_ENV: Env = parseEnv({
  DATABASE_URL: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest",
  JWT_SECRET: "test-secret-that-is-at-least-32-bytes-long!!",
  JWT_ISSUER: "biggest-api",
  JWT_AUDIENCE: "biggest-app",
  CORS_ORIGINS: "http://localhost:3000",
  ENVIRONMENT: "test",
});

/** A Map-backed KVNamespace that honours TTLs. */
export class MemoryKV {
  private store = new Map<string, { value: string; expiresAt: number | null }>();

  async get(key: string): Promise<string | null> {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt !== null && hit.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return hit.value;
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  /**
   * Stub-only: the live keys.
   *
   * Not part of the Workers KV API — it exists so a test can reset a bucket without
   * knowing every key it might have written (`login:fail:<phone>`, `login_ip:<ip>`, …).
   */
  keys(): string[] {
    return [...this.store.keys()];
  }

  clear(): void {
    this.store.clear();
  }
}

export const testKV = new MemoryKV();

beforeEach(async () => {
  await resetSql();
  const sql = getSql(TEST_ENV);
  try {
    await sql`SELECT 1 FROM companies LIMIT 1`;
  } catch (error) {
    throw new Error(
      `The test database is not reachable at ${TEST_ENV.DATABASE_URL}.\n` +
        `Run: pnpm db:reset && pnpm db:migrate && pnpm db:seed\n` +
        `Original error: ${(error as Error).message}`,
    );
  }
});

afterAll(async () => {
  await resetSql();
});
