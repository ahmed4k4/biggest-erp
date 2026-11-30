/**
 * The error contract — one module, so there is exactly one way to fail.
 *
 * Two shapes coexist here on purpose:
 *   - `Errors.*` / `ApiError` — what route code **throws**;
 *   - `problem(...)` / `Problem` — the RFC 7807 body that goes **on the wire**.
 *
 * The onError handler (middleware/errors.ts) only has to know these two, and a
 * Postgres SQLSTATE table maps database failures onto the same vocabulary (§8).
 *
 * Codes are SCREAMING_SNAKE and stable; clients branch on `code`, never on the
 * human-readable `detail` or `title`.
 */
export interface FieldError {
  /** Dotted path into the request body, e.g. `entries[0].client_id`. */
  path: string;
  message: string;
}
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  instance: string;
  errors?: FieldError[];
  [member: string]: unknown;
}
/** HTTP status → the RFC 7807 `title` used for it. */
const TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Payload Too Large",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
};
/** Build an RFC 7807 problem document. `type` is derived from the code so every
 * error has a dereferenceable URI without a lookup table to maintain. */
export function problem(
  status: number,
  code: string,
  detail: string,
  instance: string,
  extra: Record<string, unknown> = {},
): Problem {
  return {
    type: `https://errors.biggest.app/${code.toLowerCase().replaceAll("_", "-")}`,
    title: TITLES[status] ?? "Error",
    status,
    code,
    detail,
    instance,
    ...extra,
  };
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly errors?: FieldError[],
    /** Extra problem members (e.g. `retry_after`, `missing` permission). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(detail);
    this.name = "ApiError";
  }
  /** The wire representation. `instance` is the request path. */
  toProblem(instance: string): Problem {
    return problem(this.status, this.code, this.message, instance, {
      ...(this.errors ? { errors: this.errors } : {}),
      ...this.extra,
    });
  }
}
export const Errors = {
  badRequest: (detail: string, code = "INVALID_REQUEST", errors?: FieldError[]) =>
    new ApiError(400, code, detail, errors),
  unprocessable: (detail: string, code = "UNPROCESSABLE", errors?: FieldError[]) =>
    new ApiError(422, code, detail, errors),
  unauthorized: (detail = "Authentication required.", code = "UNAUTHENTICATED") =>
    new ApiError(401, code, detail),
  forbidden: (detail: string, code = "FORBIDDEN", extra?: Record<string, unknown>) =>
    new ApiError(403, code, detail, undefined, extra),
  notFound: (detail = "Not found.", code = "NOT_FOUND") => new ApiError(404, code, detail),
  conflict: (detail: string, code = "CONFLICT") => new ApiError(409, code, detail),
  tooMany: (detail: string, retryAfterSeconds: number) =>
    new ApiError(429, "RATE_LIMITED", detail, undefined, { retry_after: retryAfterSeconds }),
  payloadTooLarge: (detail: string, code = "PAYLOAD_TOO_LARGE") => new ApiError(413, code, detail),
  internal: (detail = "Internal server error.", code = "INTERNAL_ERROR") =>
    new ApiError(500, code, detail),
} as const;
/** Map a Postgres SQLSTATE to HTTP (brief §8). */
export function statusForSqlState(state: string | undefined): { status: number; code: string } {
  switch (state) {
    case "23505":
      return { status: 409, code: "UNIQUE_VIOLATION" };
    case "23503":
      return { status: 422, code: "FOREIGN_KEY_VIOLATION" };
    case "23502":
    case "23514":
    case "22P02":
      return { status: 400, code: "INVALID_INPUT_SYNTAX" };
    case "28000":
    case "42501":
      return { status: 500, code: "ROLE_MISCONFIGURED" };
    case "P0001":
      return { status: 400, code: "RULE_VIOLATION" };
    default:
      return { status: 500, code: "INTERNAL_ERROR" };
  }
}
