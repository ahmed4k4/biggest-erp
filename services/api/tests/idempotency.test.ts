/**
 * Idempotency middleware — the KV-less fallback and the key contract (D-53).
 *
 * In production a KV namespace is bound, but the middleware has an in-process
 * fallback so a local run works without one. That fallback is the path a
 * self-hosted or test deployment would take, so it is exercised directly rather
 * than only through a request that happens to bind KV.
 */
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppEnv } from "../src/types";
import { idempotency, readBody, resetIdempotency } from "../src/middleware/idempotency";
import { onError } from "../src/middleware/errors";

function makeApp() {
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.use("*", readBody);
  app.use("*", idempotency);
  app.post("/echo", (c) => c.json({ ok: true, body: c.get("rawBody") ?? "" }));
  app.get("/read", (c) => c.json({ ok: true }));
  return app;
}

describe("idempotency — without a KV binding", () => {
  beforeEach(() => resetIdempotency());

  it("lets a GET through without a key", async () => {
    const res = await makeApp().request("/read", {}, {});
    expect(res.status).toBe(200);
  });

  it("rejects a write with no key", async () => {
    const res = await makeApp().request("/echo", { method: "POST", body: "{}" }, {});
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });

  it("rejects a key that is too short", async () => {
    const res = await makeApp().request(
      "/echo",
      { method: "POST", body: "{}", headers: { "X-Idempotency-Key": "short" } },
      {},
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("IDEMPOTENCY_KEY_INVALID");
  });

  it("accepts a well-formed key and caches the response", async () => {
    const app = makeApp();
    const key = "order-1234-abcd";
    const first = await app.request(
      "/echo",
      { method: "POST", body: '{"a":1}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    expect(first.status).toBe(200);
    const firstBody = await first.text();

    const second = await app.request(
      "/echo",
      { method: "POST", body: '{"a":1}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    expect(await second.text()).toBe(firstBody);
    // A replay is marked, so a client can tell it happened.
    expect(second.headers.get("Idempotent-Replayed")).toBe("true");
  });

  it("rejects the same key with a different body", async () => {
    const app = makeApp();
    const key = "order-5678-efgh";
    await app.request(
      "/echo",
      { method: "POST", body: '{"a":1}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    const conflicted = await app.request(
      "/echo",
      { method: "POST", body: '{"a":2}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    expect(conflicted.status).toBe(409);
  });

  it("scopes keys per caller — an anonymous caller still collides, by design", async () => {
    const app = makeApp();
    const key = "shared-key-9999";
    await app.request(
      "/echo",
      { method: "POST", body: '{"x":1}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    // With no resolved claims both requests are `anon`, and the cache key is
    // `idem:anon:anon:…` — so the second is (correctly) treated as a replay of the
    // first with a different body, i.e. a 409. The per-caller scoping lives in
    // that key prefix; this test pins the anonymous half of it.
    const second = await app.request(
      "/echo",
      { method: "POST", body: '{"x":2}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    expect(second.status).toBe(409);
  });

  it("treats the same key and same body as a replay", async () => {
    const app = makeApp();
    const key = "replay-key-4242";
    await app.request(
      "/echo",
      { method: "POST", body: '{"same":true}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    const replay = await app.request(
      "/echo",
      { method: "POST", body: '{"same":true}', headers: { "X-Idempotency-Key": key } },
      {},
    );
    expect(replay.status).toBe(200);
    expect(replay.headers.get("Idempotent-Replayed")).toBe("true");
  });
});
