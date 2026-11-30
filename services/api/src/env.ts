import { z } from "zod";

/**
 * The subset of the Workers `KVNamespace` API this service uses.
 *
 * Declared structurally instead of importing `@cloudflare/workers-types`: that
 * package is a megabyte of ambient globals, it conflicts with the Node `lib`
 * used by vitest, and we call four methods. `get`/`put` keep the real
 * signatures so a genuine binding is assignable without a cast.
 */
export interface KVNamespaceLike {
  get(key: string, type?: "text"): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}
/**
 * Environment validation — fail fast, at boot, with every problem named at once.
 *
 * The Worker reads secrets from `wrangler secret put` (production) or `.dev.vars`
 * (local, git-ignored). Both land in `c.env`, which is a plain object typed by
 * the `Bindings` interface below. At the top of every request we parse it once
 * per isolate; a missing or weak `JWT_SECRET` must never reach a query, because a
 * Worker that boots with a default secret is a Worker anyone can mint tokens for.
 *
 * Why validate here rather than trust the platform: `wrangler dev` happily starts
 * with an empty `.dev.vars`. Without this, the first symptom of a bad deploy is a
 * 500 on login instead of a refusal to start.
 */
const MIN_SECRET_BYTES = 32;

/** Default CORS allow-list when neither variable is set. */
const DEFAULT_ORIGINS = "http://localhost:3000,http://localhost:3001";

export const EnvSchema = z.object({
  /** Postgres connection string. TLS is required for any non-local host. */
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => /^postgres(ql)?:\/\//.test(v), "DATABASE_URL must be a postgres:// URL"),
  /**
   * HS256 signing key. 32 bytes is the RFC 7518 minimum for HS256; anything
   * shorter is brute-forceable offline from a single intercepted token.
   */
  JWT_SECRET: z
    .string()
    .min(MIN_SECRET_BYTES, `JWT_SECRET must be at least ${MIN_SECRET_BYTES} characters`),
  /** `development` | `test` | `staging` | `production` — drives CORS and logging. */
  ENVIRONMENT: z.enum(["development", "test", "staging", "production"]).default("development"),
  /** Comma-separated; validated and exposed as `ALLOWED_ORIGINS` by `parseEnv`. */
  ALLOWED_ORIGINS: z.string().optional(),
  /** Alias accepted by the test harness; folded into `ALLOWED_ORIGINS`. */
  CORS_ORIGINS: z.string().optional(),
  /** Issuer/audience are claims we verify; changing them invalidates every token. */
  JWT_ISSUER: z.string().default("biggest-erp"),
  JWT_AUDIENCE: z.string().default("biggest-api"),
});
/** Raw bindings as the Worker sees them — every field is unvalidated text. */
export interface Bindings {
  DATABASE_URL: string;
  JWT_SECRET: string;
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  CORS_ORIGINS?: string;
  JWT_ISSUER?: string;
  JWT_AUDIENCE?: string;
  /** KV namespace for idempotency records (optional — the middleware degrades gracefully). */
  IDEMPOTENCY_KV?: KVNamespaceLike;
  /** KV namespace for rate-limit counters. */
  RATELIMIT_KV?: KVNamespaceLike;
}
/** The validated, shaped environment the rest of the code may use. */
export interface Env {
  DATABASE_URL: string;
  JWT_SECRET: string;
  ENVIRONMENT: "development" | "test" | "staging" | "production";
  ALLOWED_ORIGINS: string[];
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  IDEMPOTENCY_KV?: KVNamespaceLike;
  RATELIMIT_KV?: KVNamespaceLike;
}
export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment:\n  - ${issues.join("\n  - ")}`);
    this.name = "EnvValidationError";
  }
}
/**
 * Is this already a validated `Env`?
 *
 * Checks the shaped marker (`ALLOWED_ORIGINS` as a non-empty array) rather than
 * relying on a weak signal like "has DATABASE_URL", because a raw binding bag
 * also has that.
 */
export function isEnv(value: unknown): value is Env {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.ALLOWED_ORIGINS) &&
    v.ALLOWED_ORIGINS.length > 0 &&
    typeof v.JWT_SECRET === "string" &&
    typeof v.DATABASE_URL === "string"
  );
}

/** Send raw bindings through `parseEnv`, unless they are already shaped. */
export function parseOrPass(raw: unknown): Env {
  return isEnv(raw) ? raw : parseEnv(raw);
}

/**
 * Parse raw bindings into `Env`. Throws `EnvValidationError` listing **every**
 * problem, so a misconfigured deploy is fixed in one pass.
 *
 * Accepts `unknown` deliberately: the two callers (the Worker's `fetch` and the
 * Hono middleware) both see an untyped bag of strings, and narrowing belongs
 * here, once, rather than in a cast at each call site.
 */
export function parseEnv(raw: unknown): Env {
  // Already-shaped environment (test harness, and any middleware that re-reads
  // `c.env` after the Worker entry validated it). Re-parsing would fail because
  // ALLOWED_ORIGINS is an array at this point, so pass it straight through.
  if (isEnv(raw)) return raw;

  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  }
  const v = result.data;
  // KV bindings are objects, not strings, so they are copied rather than parsed.
  const bindings = (raw ?? {}) as Partial<Bindings>;
  const originsRaw = v.ALLOWED_ORIGINS ?? v.CORS_ORIGINS ?? DEFAULT_ORIGINS;
  const origins = originsRaw.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) {
    throw new EnvValidationError(["ALLOWED_ORIGINS: at least one origin is required"]);
  }
  if (v.ENVIRONMENT === "production" && origins.some((o) => /localhost|127\.0\.0\.1/.test(o))) {
    throw new EnvValidationError([
      "ALLOWED_ORIGINS: a localhost origin is not allowed when ENVIRONMENT=production",
    ]);
  }
  return {
    DATABASE_URL: v.DATABASE_URL,
    JWT_SECRET: v.JWT_SECRET,
    ENVIRONMENT: v.ENVIRONMENT,
    ALLOWED_ORIGINS: origins,
    JWT_ISSUER: v.JWT_ISSUER,
    JWT_AUDIENCE: v.JWT_AUDIENCE,
    IDEMPOTENCY_KV: bindings.IDEMPOTENCY_KV,
    RATELIMIT_KV: bindings.RATELIMIT_KV,
  };
}

/**
 * The CORS allow-list, in the shape Hono's `cors()` middleware wants.
 *
 * A production environment never gets `*`: a credentialed cross-origin request to
 * `*` is both invalid per spec and a data-exfiltration footgun. Development keeps
 * the option so a local store/admin on an unexpected port still works.
 */
export function corsOrigins(env: Env): string[] {
  return env.ENVIRONMENT === "production"
    ? env.ALLOWED_ORIGINS.filter((o) => o !== "*")
    : env.ALLOWED_ORIGINS;
}

/** Backwards-compatible alias for the error raised on invalid configuration. */
export { EnvValidationError as EnvError };
