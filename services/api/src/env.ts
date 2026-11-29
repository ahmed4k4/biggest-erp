import { z } from "zod";

/**
 * Environment — validated once, at boot, so a missing secret is a startup
 * failure rather than a 500 in production (D-45).
 *
 * Every value is a string in a Worker binding; zod does the coercion so the rest
 * of the code never parses `process.env`-style strings by hand.
 */
const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  /** HS256 signing key. 32 bytes minimum; a short secret is a real weakness. */
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_ISSUER: z.string().default("biggest-api"),
  JWT_AUDIENCE: z.string().default("biggest-app"),
  /** Comma-separated origin whitelist for CORS. */
  CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001"),
  ENVIRONMENT: z.enum(["development", "test", "production"]).default("development"),
  /** Optional: KV namespaces are optional in local test runs (see D-46). */
  IDEMPOTENCY_KV: z.any().optional(),
  RATE_LIMIT_KV: z.any().optional(),
});

export type Env = z.infer<typeof EnvSchema> & {
  IDEMPOTENCY_KV?: KVNamespaceLike;
  RATE_LIMIT_KV?: KVNamespaceLike;
};

/**
 * The slice of the KV API we use. Declared structurally so the tests can pass a
 * plain Map-backed stub without importing the Workers types.
 */
export interface KVNamespaceLike {
  get(key: string, type?: "text"): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export class EnvError extends Error {
  constructor(message: string) {
    super(`Environment invalid: ${message}`);
    this.name = "EnvError";
  }
}

/** Throws `EnvError` with every problem listed, so one boot fixes them all. */
export function parseEnv(raw: Record<string, unknown>): Env {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new EnvError(detail);
  }
  return result.data as Env;
}

/** CORS origins as an array, trimmed. */
export function corsOrigins(env: Env): string[] {
  return env.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}
