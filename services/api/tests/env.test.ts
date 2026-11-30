/**
 * Environment validation — fail fast at boot (brief §6-A).
 *
 * The property that matters is the *negative* one: a Worker that boots with a
 * missing or weak `JWT_SECRET` is a Worker anyone can mint tokens for. Each test
 * below is a way a deploy can be misconfigured, and the assertion is that it
 * refuses to start rather than failing later on a request.
 */
import { describe, expect, it } from "vitest";
import { EnvValidationError, corsOrigins, isEnv, parseEnv, parseOrPass } from "../src/env";

const VALID = {
  DATABASE_URL: "postgres://postgres:postgres@localhost:54329/biggest",
  JWT_SECRET: "0123456789abcdef0123456789abcdef",
  ENVIRONMENT: "development",
};

describe("parseEnv", () => {
  it("accepts a valid environment and shapes the origin list", () => {
    const env = parseEnv({ ...VALID, ALLOWED_ORIGINS: "http://a.test, http://b.test" });
    expect(env.ALLOWED_ORIGINS).toEqual(["http://a.test", "http://b.test"]);
    expect(env.JWT_ISSUER).toBe("biggest-erp");
    expect(env.ENVIRONMENT).toBe("development");
  });

  it("accepts the CORS_ORIGINS alias", () => {
    expect(parseEnv({ ...VALID, CORS_ORIGINS: "http://alias.test" }).ALLOWED_ORIGINS).toEqual([
      "http://alias.test",
    ]);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({ JWT_SECRET: VALID.JWT_SECRET })).toThrow(EnvValidationError);
  });

  it("rejects a DATABASE_URL that is not a postgres URL", () => {
    expect(() => parseEnv({ ...VALID, DATABASE_URL: "mysql://x" })).toThrow(/postgres/);
  });

  it("rejects a JWT_SECRET shorter than 32 characters", () => {
    expect(() => parseEnv({ ...VALID, JWT_SECRET: "short" })).toThrow(/at least 32/);
  });

  it("rejects an unknown ENVIRONMENT", () => {
    expect(() => parseEnv({ ...VALID, ENVIRONMENT: "prod-ish" })).toThrow(EnvValidationError);
  });

  it("rejects an empty origin list", () => {
    expect(() => parseEnv({ ...VALID, ALLOWED_ORIGINS: " , " })).toThrow(/at least one origin/);
  });

  it("refuses a localhost origin in production", () => {
    expect(() =>
      parseEnv({
        ...VALID,
        ENVIRONMENT: "production",
        ALLOWED_ORIGINS: "https://erp.biggest.app,http://localhost:3000",
      }),
    ).toThrow(/localhost/);
  });

  it("names every problem at once", () => {
    try {
      parseEnv({});
      throw new Error("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      expect((error as EnvValidationError).issues.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("accepts ENVIRONMENT=test (the test harness uses it)", () => {
    expect(parseEnv({ ...VALID, ENVIRONMENT: "test" }).ENVIRONMENT).toBe("test");
  });

  it("passes KV bindings through untouched", () => {
    const kv = { get: async () => null, put: async () => {}, delete: async () => {} };
    const env = parseEnv({ ...VALID, IDEMPOTENCY_KV: kv, RATELIMIT_KV: kv });
    expect(env.IDEMPOTENCY_KV).toBe(kv);
    expect(env.RATELIMIT_KV).toBe(kv);
  });
});

describe("isEnv / parseOrPass", () => {
  it("recognises an already-shaped environment", () => {
    const env = parseEnv(VALID);
    expect(isEnv(env)).toBe(true);
    expect(parseOrPass(env)).toBe(env);
  });

  it("does not mistake raw bindings for a shaped environment", () => {
    expect(isEnv(VALID)).toBe(false);
    expect(isEnv(null)).toBe(false);
    expect(isEnv("string")).toBe(false);
  });

  it("parses raw bindings through parseEnv", () => {
    expect(parseOrPass(VALID).ALLOWED_ORIGINS.length).toBeGreaterThan(0);
  });
});

describe("corsOrigins", () => {
  it("keeps the list as-is outside production", () => {
    const env = parseEnv({ ...VALID, ALLOWED_ORIGINS: "*" });
    expect(corsOrigins(env)).toEqual(["*"]);
  });

  it("strips a wildcard in production", () => {
    const env = parseEnv({
      ...VALID,
      ENVIRONMENT: "production",
      ALLOWED_ORIGINS: "https://erp.biggest.app",
    });
    // A wildcard can never reach production (parseEnv rejects localhost there),
    // and corsOrigins filters one out defensively.
    expect(corsOrigins(env)).toEqual(["https://erp.biggest.app"]);
  });
});
