/**
 * RFC 7807 `application/problem+json` errors.
 *
 * Every error the API returns has the same shape, so a client has one error path:
 *
 *   { type, title, status, detail, instance, code?, errors? }
 *
 * `code` is the machine-readable discriminator (stable across releases);
 * `errors` is present only for validation failures.
 */

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code?: string;
  errors?: { path: string; message: string }[];
  /** Present on 429. */
  retry_after?: number;
}

const BASE = "https://errors.biggest.app";

export function problem(
  status: number,
  code: string,
  detail: string,
  instance = "",
  extra: Partial<ProblemDetails> = {},
): ProblemDetails {
  return {
    type: `${BASE}/${code.toLowerCase().replace(/_/g, "-")}`,
    title: titleFor(status),
    status,
    detail,
    instance,
    code,
    ...extra,
  };
}

function titleFor(status: number): string {
  switch (status) {
    case 400:
      return "Bad Request";
    case 401:
      return "Unauthorized";
    case 403:
      return "Forbidden";
    case 404:
      return "Not Found";
    case 409:
      return "Conflict";
    case 413:
      return "Payload Too Large";
    case 422:
      return "Unprocessable Entity";
    case 429:
      return "Too Many Requests";
    case 500:
      return "Internal Server Error";
    default:
      return "Error";
  }
}

/** A typed error a handler can throw to produce a specific problem document. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
    readonly extra: Partial<ProblemDetails> = {},
  ) {
    super(detail);
    this.name = "ApiError";
  }

  toProblem(instance = ""): ProblemDetails {
    return problem(this.status, this.code, this.detail, instance, this.extra);
  }
}

export const Errors = {
  unauthorized: (detail = "Authentication required.") => new ApiError(401, "UNAUTHORIZED", detail),
  forbidden: (detail = "You do not have permission to perform this action.", missing?: string) =>
    new ApiError(
      403,
      "PERMISSION_DENIED",
      detail,
      missing ? { errors: [{ path: "permission", message: missing }] } : {},
    ),
  notFound: (what = "Resource") => new ApiError(404, "NOT_FOUND", `${what} not found.`),
  conflict: (detail: string, code = "CONFLICT") => new ApiError(409, code, detail),
  unprocessable: (detail: string, code = "UNPROCESSABLE") => new ApiError(422, code, detail),
  badRequest: (detail: string, code = "BAD_REQUEST") => new ApiError(400, code, detail),
  tooMany: (detail: string, retryAfter: number) =>
    new ApiError(429, "RATE_LIMITED", detail, { retry_after: retryAfter }),
};
