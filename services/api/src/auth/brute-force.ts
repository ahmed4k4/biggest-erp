import type { KVNamespaceLike } from "../env";

/**
 * Brute-force protection for login.
 *
 * Five failures per phone in fifteen minutes, then 429 with `retry_after`.
 * Backed by KV when bound, and by an in-process Map otherwise — the fallback is
 * per-isolate, so it is weaker, but it means a local run and the tests work
 * without a KV binding (D-46).
 */

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

interface Bucket {
  count: number;
  resetAt: number;
}

const memory = new Map<string, Bucket>();

function key(phone: string): string {
  return `login:fail:${phone}`;
}

export interface BruteForceResult {
  limited: boolean;
  retryAfterSeconds: number;
}

export async function checkLoginLimit(
  kv: KVNamespaceLike | undefined,
  phone: string,
  now = Date.now(),
): Promise<BruteForceResult> {
  if (kv) {
    const raw = await kv.get(key(phone));
    if (!raw) return { limited: false, retryAfterSeconds: 0 };
    const bucket = JSON.parse(raw) as Bucket;
    if (bucket.resetAt > now && bucket.count >= MAX_FAILURES) {
      return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    return { limited: false, retryAfterSeconds: 0 };
  }

  const bucket = memory.get(key(phone));
  if (bucket && bucket.resetAt > now && bucket.count >= MAX_FAILURES) {
    return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { limited: false, retryAfterSeconds: 0 };
}

export async function recordLoginFailure(
  kv: KVNamespaceLike | undefined,
  phone: string,
  now = Date.now(),
): Promise<void> {
  if (kv) {
    const raw = await kv.get(key(phone));
    const bucket: Bucket = raw
      ? (JSON.parse(raw) as Bucket)
      : { count: 0, resetAt: now + WINDOW_MS };
    if (bucket.resetAt <= now) {
      bucket.count = 0;
      bucket.resetAt = now + WINDOW_MS;
    }
    bucket.count += 1;
    await kv.put(key(phone), JSON.stringify(bucket), {
      expirationTtl: Math.ceil((bucket.resetAt - now) / 1000),
    });
    return;
  }

  const bucket = memory.get(key(phone));
  if (!bucket || bucket.resetAt <= now) {
    memory.set(key(phone), { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  bucket.count += 1;
}

export async function clearLoginFailures(
  kv: KVNamespaceLike | undefined,
  phone: string,
): Promise<void> {
  if (kv) {
    await kv.delete(key(phone));
    return;
  }
  memory.delete(key(phone));
}

/** Tests only: wipe the in-process buckets. */
export function resetLoginLimits(): void {
  memory.clear();
}
