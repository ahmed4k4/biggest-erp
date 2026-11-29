import type { Env, KVNamespaceLike } from "./env";
import type { Claims } from "./db/client";

/** Per-request values placed on the Hono context. */
export interface Variables {
  requestId: string;
  claims: Claims;
  jti: string;
  /** Raw request body, kept for the idempotency hash. */
  rawBody?: string;
  startedAt: number;
}

export type AppEnv = {
  Bindings: Env & {
    IDEMPOTENCY_KV?: KVNamespaceLike;
    RATE_LIMIT_KV?: KVNamespaceLike;
  };
  Variables: Variables;
};
