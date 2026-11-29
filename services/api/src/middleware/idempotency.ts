import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import type { KVNamespaceLike } from "../env";

/**
 * Idempotency — `X-Idempotency-Key` on every non-GET (D-53).
 *
 *   same key + same body  → replay the stored response (no second side effect)
 *   same key + other body → 409 IDEMPOTENCY_MISMATCH
 *   no key on a non-GET   → 400 IDEMPOTENCY_KEY_REQUIRED
 *
 * The cache key includes the tenant and the caller, so one company's key can
 * never replay another's response. KV with a 24h TTL; a Map otherwise.
 */

const TTL_SECONDS = 24 * 60 * 60;

interface CachedResponse {
  request_hash: string;
  status: number;
  body: string;
  content_type: string;
}

const memory = new Map<string, { value: CachedResponse; expiresAt: number }>();

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  let hex = "";
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

async function get(kv: KVNamespaceLike | undefined, key: string): Promise<CachedResponse | null> {
  if (kv) {
    const raw = await kv.get(key);
    return raw ? (JSON.parse(raw) as CachedResponse) : null;
  }
  const hit = memory.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return hit.value;
}

async function put(
  kv: KVNamespaceLike | undefined,
  key: string,
  value: CachedResponse,
): Promise<void> {
  if (kv) {
    await kv.put(key, JSON.stringify(value), { expirationTtl: TTL_SECONDS });
    return;
  }
  memory.set(key, { value, expiresAt: Date.now() + TTL_SECONDS * 1000 });
}

/** Read the body once and cache it (the handler still gets the original). */
export const readBody: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const text = await c.req.raw.clone().text();
    c.set("rawBody", text);
  }
  await next();
};

export const idempotency: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD") {
    await next();
    return;
  }

  const key = c.req.header("X-Idempotency-Key");
  if (!key) {
    throw Errors.badRequest(
      "X-Idempotency-Key is required on write requests.",
      "IDEMPOTENCY_KEY_REQUIRED",
    );
  }
  if (!/^[\w:-]{8,128}$/.test(key)) {
    throw Errors.badRequest(
      "X-Idempotency-Key must be 8-128 url-safe characters.",
      "IDEMPOTENCY_KEY_INVALID",
    );
  }

  const claims = c.get("claims");
  const tenant = claims?.app_metadata.company_id ?? "anon";
  const subject = claims?.app_metadata.user_id ?? claims?.app_metadata.device_id ?? "anon";
  const path = new URL(c.req.url).pathname;

  const cacheKey = `idem:${tenant}:${subject}:${c.req.method}:${path}:${key}`;
  const requestHash = await sha256(c.get("rawBody") ?? "");

  const existing = await get(c.env.IDEMPOTENCY_KV, cacheKey);
  if (existing) {
    if (existing.request_hash !== requestHash) {
      throw Errors.conflict(
        "This Idempotency-Key was used with a different request body.",
        "IDEMPOTENCY_MISMATCH",
      );
    }
    // Replay, flagged so a caller can tell a replay from a fresh write.
    return new Response(existing.body, {
      status: existing.status,
      headers: {
        "Content-Type": existing.content_type,
        "Idempotent-Replayed": "true",
        "X-Request-Id": c.get("requestId") ?? "",
      },
    });
  }

  await next();

  // Only a successful or client-error response is cached. A 5xx may be a
  // transient failure the caller should be allowed to retry with the same key.
  if (c.res.status < 500) {
    const body = await c.res.clone().text();
    await put(c.env.IDEMPOTENCY_KV, cacheKey, {
      request_hash: requestHash,
      status: c.res.status,
      body,
      content_type: c.res.headers.get("Content-Type") ?? "application/json",
    });
  }
};

/** Tests only. */
export function resetIdempotency(): void {
  memory.clear();
}
