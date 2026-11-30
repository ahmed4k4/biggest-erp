import { describe, expect, it, beforeAll } from "vitest";
import { call, resetAll, tokenFor } from "./harness";

/**
 * Infrastructure behaviour: health, routing, error shape, validation.
 * If these fail, nothing else is meaningful.
 */
beforeAll(async () => {
  await resetAll();
});

describe("health & routing", () => {
  it("GET /health returns 200 without auth", async () => {
    const res = await call("GET", "/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.service).toBe("biggest-api");
  });

  it("an unknown route returns RFC 7807 404", async () => {
    const res = await call("GET", "/v1/nope", { token: await tokenFor("SYS_ADMIN") });
    expect(res.status).toBe(404);
    const body = (await res.json()) as {
      type: string;
      title: string;
      status: number;
      code: string;
    };
    expect(body.status).toBe(404);
    expect(body.code).toBe("ROUTE_NOT_FOUND");
    expect(body.type).toContain("errors.biggest.app");
  });

  it("echoes a request id on every response", async () => {
    const res = await call("GET", "/health", { headers: { "X-Request-Id": "abc12345xyz" } });
    expect(res.headers.get("X-Request-Id")).toBe("abc12345xyz");
  });

  it("mints a request id when the caller does not send one", async () => {
    const res = await call("GET", "/health");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
  });
});

describe("validation", () => {
  it("a malformed login body returns 400 with a problem document", async () => {
    const res = await call("POST", "api/v1/auth/login".replace("api/", ""), {
      body: { phone: "x", pin: "nope" },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { status: number; code?: string; type: string };
    expect(body.status).toBe(400);
    expect(JSON.stringify(body)).toContain("validation");
  });

  it("an invalid UUID path parameter is rejected before touching the database", async () => {
    const res = await call("GET", "/v1/catalog/models/not-a-uuid", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(400);
  });

  it("a missing bearer token returns 401 for a protected route", async () => {
    const res = await call("GET", "/v1/catalog/models");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("UNAUTHORIZED");
  });

  it("a garbage bearer token returns 401, not 500", async () => {
    const res = await call("GET", "/v1/catalog/models", { token: "not.a.jwt" });
    expect(res.status).toBe(401);
  });
});
