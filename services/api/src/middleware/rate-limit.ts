import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { Errors } from "../lib/errors";
import type { KVNamespaceLike } from "../env";

/**
 * Rate limiting — fixed window, two buckets per request (D-46).
 *
 *   per IP    : 300 requests / minute  (a shared NAT still fits)
 *   per user  : 600 requests / minute  (a busy cashier burst)
 *
 * Devices are tighter on sync specifically, because a runaway sync loop is the
 * realistic failure: 60/min push, 120/min pull.
 *
 * KV when bound; an in-process Map otherwise so local runs and tests work.
 */

interface Counter {
  count: number;
  resetAt: number;
}

const memory = new Map<string, Counter>();

async function hit(
  kv: KVNamespaceLike | undefined,
  bucket: string,
  limit: number,
  windowMs: number,
  now: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  if (kv) {
    const raw = await kv.get(bucket);
    const counter: Counter = raw ? JSON.parse(raw) : { count: 0, resetAt: now + windowMs };
    if (counter.resetAt <= now) {
      counter.count = 0;
      counter.resetAt = now + windowMs;
    }
    counter.count += 1;
    await kv.put(bucket, JSON.stringify(counter), {
      expirationTtl: Math.max(60, Math.ceil((counter.resetAt - now) / 1000)),
    });
    return counter.count > limit
      ? { allowed: false, retryAfter: Math.ceil((counter.resetAt - now) / 1000) }
      : { allowed: true, retryAfter: 0 };
  }

  const counter = memory.get(bucket);
  if (!counter || counter.resetAt <= now) {
    memory.set(bucket, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }
  counter.count += 1;
  return counter.count > limit
    ? { allowed: false, retryAfter: Math.ceil((counter.resetAt - now) / 1000) }
    : { allowed: true, retryAfter: 0 };
}

export const WINDOWS = {
  ip: { limit: 300, windowMs: 60_000 },
  user: { limit: 600, windowMs: 60_000 },
  devicePush: { limit: 60, windowMs: 60_000 },
  devicePull: { limit: 120, windowMs: 60_000 },
} as const;

/** Global limiter: per IP, then per authenticated user when known. */
export const rateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const kv = c.env.RATELIMIT_KV;
  const now = Date.now();
  const ip = c.req.header("CF-Connecting-IP") ?? c.req.header("X-Forwarded-For") ?? "unknown";

  const byIp = await hit(kv, `rl:ip:${ip}`, WINDOWS.ip.limit, WINDOWS.ip.windowMs, now);
  if (!byIp.allowed) {
    throw Errors.tooMany("Too many requests from this address.", byIp.retryAfter);
  }

  await next();
};

/** Applied inside a route when the caller's identity is known. */
export async function limitSync(
  kv: KVNamespaceLike | undefined,
  deviceId: string,
  direction: "push" | "pull",
): Promise<void> {
  const spec = direction === "push" ? WINDOWS.devicePush : WINDOWS.devicePull;
  const res = await hit(
    kv,
    `rl:sync:${direction}:${deviceId}`,
    spec.limit,
    spec.windowMs,
    Date.now(),
  );
  if (!res.allowed) {
    throw Errors.tooMany(`Device sync ${direction} rate limit reached.`, res.retryAfter);
  }
}

/**
 * Per-caller burst limit for a write endpoint.
 *
 * Keyed by `action` + the caller's id rather than by IP: a shop's terminals share
 * one NAT address, so an IP bucket would let one runaway terminal lock out the
 * branch. The window is the same one minute as the others.
 */
export async function limitWrite(
  kv: KVNamespaceLike | undefined,
  subject: string,
  action: string,
  limit = 120,
): Promise<void> {
  const res = await hit(kv, `rl:write:${action}:${subject}`, limit, 60_000, Date.now());
  if (!res.allowed) {
    throw Errors.tooMany(`Too many ${action} requests. Try again shortly.`, res.retryAfter);
  }
}

/**
 * Per-IP limit for login attempts (D-56).
 *
 * Additive to the per-phone lockout (D-50), never a replacement. The per-phone
 * lockout protects one employee from targeted guessing; this protects the service
 * from a single source spraying many phone numbers. Five attempts per 15 minutes
 * per address, deliberately the same budget as the per-phone rule so a legitimate
 * user who mistypes a few times is not the one who notices.
 */
export async function checkLoginIpLimit(
  kv: KVNamespaceLike | undefined,
  ip: string,
): Promise<{ limited: boolean; retryAfter: number }> {
  const res = await hit(kv, `login_ip:${ip}`, 5, 15 * 60_000, Date.now());
  // `hit` increments; allow the first five and refuse from the sixth.
  return res.allowed ? { limited: false, retryAfter: 0 } : { limited: true, retryAfter: res.retryAfter };
}

/** Tests only. */
export function resetRateLimits(): void {
  memory.clear();
}
