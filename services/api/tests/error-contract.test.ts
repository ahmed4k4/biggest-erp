/**
 * The error contract — RFC 7807 mapping and SQLSTATE translation (brief §8).
 *
 * These are unit tests against the mapper itself, because the alternative is
 * provoking each database failure through HTTP. A wrong mapping here is what
 * turns "duplicate phone" into a 500, so each SQLSTATE that the application
 * can realistically cause is asserted explicitly.
 */
import { describe, expect, it } from "vitest";
import { mapPgError } from "../src/middleware/errors";
import { ApiError, problem, statusForSqlState } from "../src/lib/errors";

describe("mapPgError — SQLSTATE → RFC 7807", () => {
  const cases: [string, number, string][] = [
    ["23505", 409, "UNIQUE_VIOLATION"],
    ["23503", 422, "FOREIGN_KEY_VIOLATION"],
    ["22P02", 400, "INVALID_INPUT_SYNTAX"],
    ["28000", 500, "ROLE_MISCONFIGURED"],
  ];

  for (const [sqlstate, status, code] of cases) {
    it(`maps ${sqlstate} to ${status} ${code}`, () => {
      const mapped = mapPgError({ code: sqlstate }, "/v1/test");
      expect(mapped).not.toBeNull();
      expect(mapped!.status).toBe(status);
      expect(mapped!.code).toBe(code);
      expect(mapped!.instance).toBe("/v1/test");
      expect(mapped!.type).toMatch(/^https:\/\/errors\.biggest\.app\//);
    });
  }

  it("uses the raised message as the code for a check violation", () => {
    const mapped = mapPgError(
      { code: "23514", message: "ATTENDANCE_DOUBLE_IN:user:branch" },
      "/v1/sync/push",
    );
    expect(mapped!.status).toBe(400);
    expect(mapped!.code).toBe("ATTENDANCE_DOUBLE_IN");
  });

  it("uses the raised message as the code for a domain exception (P0001)", () => {
    const mapped = mapPgError({ code: "P0001", message: "GRANT_EXPIRED:abc" }, "/v1/grants/use");
    expect(mapped!.status).toBe(400);
    expect(mapped!.code).toBe("GRANT_EXPIRED");
  });

  it("reports a schema mismatch as a server error", () => {
    for (const sqlstate of ["42P01", "42703"]) {
      const mapped = mapPgError({ code: sqlstate }, "/v1/x");
      expect(mapped!.status).toBe(500);
      expect(mapped!.code).toBe("SCHEMA_MISMATCH");
    }
  });

  it("returns null for an unknown SQLSTATE so the caller can 500 it", () => {
    expect(mapPgError({ code: "XX000" }, "/v1/x")).toBeNull();
    expect(mapPgError({}, "/v1/x")).toBeNull();
  });

  it("includes the constraint name in a unique-violation detail", () => {
    const mapped = mapPgError({ code: "23505", constraint_name: "customers_phone_key" }, "/v1/c");
    expect(mapped!.detail).toContain("customers_phone_key");
  });
});

describe("problem() and ApiError", () => {
  it("builds a problem document with a derived type URI", () => {
    const p = problem(403, "PERMISSION_DENIED", "nope", "/v1/x");
    expect(p.type).toBe("https://errors.biggest.app/permission-denied");
    expect(p.title).toBe("Forbidden");
    expect(p.status).toBe(403);
    expect(p.code).toBe("PERMISSION_DENIED");
  });

  it("falls back to a generic title for an unmapped status", () => {
    expect(problem(418, "TEAPOT", "short and stout", "/v1/x").title).toBe("Error");
  });

  it("serialises an ApiError, including field errors and extras", () => {
    const err = new ApiError(
      422,
      "VALIDATION_FAILED",
      "One or more fields are invalid.",
      [{ path: "phone", message: "Required" }],
      { hint: "check the form" },
    );
    const doc = err.toProblem("/v1/customers");
    expect(doc.status).toBe(422);
    expect(doc.errors).toEqual([{ path: "phone", message: "Required" }]);
    expect(doc.hint).toBe("check the form");
    expect(doc.instance).toBe("/v1/customers");
  });

  it("carries a retry_after on a rate-limit error", () => {
    const doc = new ApiError(429, "RATE_LIMITED", "slow down", undefined, {
      retry_after: 42,
    }).toProblem("/v1/auth/login");
    expect(doc.retry_after).toBe(42);
  });
});

describe("statusForSqlState", () => {
  it("covers the documented states and defaults to 500", () => {
    expect(statusForSqlState("23505").status).toBe(409);
    expect(statusForSqlState("23503").status).toBe(422);
    expect(statusForSqlState("23502").status).toBe(400);
    expect(statusForSqlState("P0001").status).toBe(400);
    expect(statusForSqlState("42501").code).toBe("ROLE_MISCONFIGURED");
    expect(statusForSqlState("XX000").status).toBe(500);
    expect(statusForSqlState(undefined).status).toBe(500);
  });
});
