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

/**
 * Per-IP login limit — five attempts per 15 minutes (D-56).
 *
 * Additive to the per-phone lockout (D-50), never a replacement. The per-phone
 * rule protects one employee from a targeted guess; this protects the service from
 * one source spraying many phone numbers. It lives here, beside the per-phone
 * counter, so both share the same storage and the same reset.
 *
 * Returns `retryAfter` in seconds for the 429 body.
 */
export async function checkLoginIpLimit(
  kv: KVNamespaceLike | undefined,
  ip: string,
  now = Date.now(),
): Promise<BruteForceResult> {
  const bucketKey = `login_ip:${ip}`;

  if (kv) {
    const raw = await kv.get(bucketKey);
    if (!raw) return { limited: false, retryAfterSeconds: 0 };
    const bucket = JSON.parse(raw) as Bucket;
    if (bucket.resetAt > now && bucket.count >= MAX_FAILURES) {
      return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    return { limited: false, retryAfterSeconds: 0 };
  }

  const bucket = memory.get(bucketKey);
  if (bucket && bucket.resetAt > now && bucket.count >= MAX_FAILURES) {
    return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { limited: false, retryAfterSeconds: 0 };
}

/** Count one login attempt against an IP address. */
export async function recordLoginIpAttempt(
  kv: KVNamespaceLike | undefined,
  ip: string,
  now = Date.now(),
): Promise<void> {
  const bucketKey = `login_ip:${ip}`;

  if (kv) {
    const raw = await kv.get(bucketKey);
    const bucket: Bucket = raw
      ? (JSON.parse(raw) as Bucket)
      : { count: 0, resetAt: now + WINDOW_MS };
    if (bucket.resetAt <= now) {
      bucket.count = 0;
      bucket.resetAt = now + WINDOW_MS;
    }
    bucket.count += 1;
    await kv.put(bucketKey, JSON.stringify(bucket), {
      expirationTtl: Math.ceil((bucket.resetAt - now) / 1000),
    });
    return;
  }

  const bucket = memory.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    memory.set(bucketKey, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  bucket.count += 1;
}

/** Tests only: wipe the in-process buckets (per-phone and per-IP). */
export function resetLoginLimits(): void {
  memory.clear();
}

/**
 * Tests only: clear KV-backed counters too.
 *
 * When a KV namespace is bound — which the test harness does, deliberately, so the
 * stronger code path is exercised — the counters live in KV, not in `memory`, and
 * `resetLoginLimits()` alone leaves them behind. A test file that logs in more than
 * five times with the same IP would then start failing for a reason that has
 * nothing to do with what it is testing.
 */
export async function resetLoginLimitsKv(kv: KVNamespaceLike | undefined): Promise<void> {
  resetLoginLimits();
  if (!kv) return;
  // The KV stub exposes only get/put/delete, so the keys are deleted explicitly.
  for (const prefix of ["login:fail:", "login_ip:"]) {
    const keys = (kv as unknown as { keys?: () => string[] }).keys?.() ?? [];
    for (const key of keys) {
      if (key.startsWith(prefix)) await kv.delete(key);
    }
  }
}

/* ─────────────────────── per-ASN (autonomous system) ───────────────────── */

/**
 * Failures per ASN before the whole network is throttled.
 *
 * 50 is ten times the per-IP limit on purpose: one address is a person or a
 * terminal, one ASN is an ISP or a mobile carrier with thousands of subscribers.
 * This bucket exists for the case neither of the other two can see — a botnet or a
 * proxy pool rotating both the phone number and the address while staying inside
 * one provider. It is **additive**: a request must clear all three buckets.
 */
const MAX_ASN_FAILURES = 50;

export async function checkLoginAsnLimit(
  kv: KVNamespaceLike | undefined,
  asn: string,
  now = Date.now(),
): Promise<BruteForceResult> {
  if (!asn) return { limited: false, retryAfterSeconds: 0 };
  const bucketKey = `login_asn:${asn}`;

  if (kv) {
    const raw = await kv.get(bucketKey);
    if (!raw) return { limited: false, retryAfterSeconds: 0 };
    const bucket = JSON.parse(raw) as Bucket;
    if (bucket.resetAt > now && bucket.count >= MAX_ASN_FAILURES) {
      return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    return { limited: false, retryAfterSeconds: 0 };
  }

  const bucket = memory.get(bucketKey);
  if (bucket && bucket.resetAt > now && bucket.count >= MAX_ASN_FAILURES) {
    return { limited: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { limited: false, retryAfterSeconds: 0 };
}

/** Count one login attempt against an ASN. */
export async function recordLoginAsnAttempt(
  kv: KVNamespaceLike | undefined,
  asn: string,
  now = Date.now(),
): Promise<void> {
  if (!asn) return;
  const bucketKey = `login_asn:${asn}`;

  if (kv) {
    const raw = await kv.get(bucketKey);
    const bucket: Bucket = raw
      ? (JSON.parse(raw) as Bucket)
      : { count: 0, resetAt: now + WINDOW_MS };
    if (bucket.resetAt <= now) {
      bucket.count = 0;
      bucket.resetAt = now + WINDOW_MS;
    }
    bucket.count += 1;
    await kv.put(bucketKey, JSON.stringify(bucket), {
      expirationTtl: Math.ceil((bucket.resetAt - now) / 1000),
    });
    return;
  }

  const bucket = memory.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    memory.set(bucketKey, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  bucket.count += 1;
}
