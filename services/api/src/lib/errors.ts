/**
 * The error contract.
 *
 * Every failure the API produces is an `ApiError`: an HTTP status, a stable
 * machine-readable `code`, and an optional set of field-level messages. The
 * onError handler turns it into RFC 7807 `application/problem+json`, so a client
 * never has to parse prose and a server never leaks a stack trace.
 *
 * Why a class rather than plain objects: routes throw, middleware catches, and
 * `instanceof` is the one check that cannot drift when a new status is added.
 */
export interface FieldError {
  /** Dotted path into the request body, e.g. `entries[0].client_id`. */
  path: string;
  message: string;
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errors?: FieldError[],
    /** Extra problem members (e.g. `retry_after`, `missing` permission). */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export const Errors = {
  badRequest: (message: string, code = "invalid_request", errors?: FieldError[]) =>
    new ApiError(400, code, message, errors),
  unprocessable: (message: string, code = "unprocessable", errors?: FieldError[]) =>
    new ApiError(422, code, message, errors),
  unauthorized: (message = "Authentication required.", code = "unauthenticated") =>
    new ApiError(401, code, message),
  forbidden: (message: string, code = "forbidden", extra?: Record<string, unknown>) =>
    new ApiError(403, code, message, undefined, extra),
  notFound: (message = "Not found.", code = "not_found") => new ApiError(404, code, message),
  conflict: (message: string, code = "conflict") => new ApiError(409, code, message),
  tooManyRequests: (message: string, retryAfterSeconds: number) =>
    new ApiError(429, "rate_limited", message, undefined, { retry_after: retryAfterSeconds }),
  payloadTooLarge: (message: string, code = "payload_too_large") =>
    new ApiError(413, code, message),
  internal: (message = "Internal server error.", code = "internal_error") =>
    new ApiError(500, code, message),
} as const;
/** Map a Postgres SQLSTATE to the HTTP status the brief mandates (§8). */
export function statusForSqlState(state: string | undefined): { status: number; code: string } {
  switch (state) {
    case "23505": // unique_violation
      return { status: 409, code: "duplicate" };
    case "23503": // foreign_key_violation
      return { status: 422, code: "invalid_reference" };
    case "23502": // not_null_violation
    case "23514": // check_violation
    case "22P02": // invalid_text_representation
      return { status: 400, code: "invalid_input" };
    case "28000": // invalid_authorization_specification
    case "42501": // insufficient_privilege
      return { status: 500, code: "role_misconfigured" };
    case "P0001": // raise_exception — our domain triggers
      return { status: 400, code: "rule_violation" };
    default:
      return { status: 500, code: "internal_error" };
  }
}
