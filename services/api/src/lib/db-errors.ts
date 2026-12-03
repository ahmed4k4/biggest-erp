import { ApiError, Errors } from "../lib/errors";
import { dbErrorInfo } from "../db/client";
import { logger } from "./logger";

/**
 * Translate a database rejection into the API's error vocabulary.
 *
 * The Phase-2/3 rules live in triggers, and they raise with a domain code as the
 * message — `INSUFFICIENT_STOCK:variant:shortfall`, `SALE_SUBTOTAL_MISMATCH:…`,
 * `TRANSFER_ILLEGAL_TRANSITION:…`. Those codes are the contract the client acts
 * on, so they are parsed out of the message and surfaced as `400 <CODE>` rather
 * than collapsing into a generic 500.
 *
 * SQLSTATE is used only to decide *whether* it was a rule rejection; the message
 * carries the meaning.
 */
export function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  const { code, constraint_name, detail } = dbErrorInfo(error);
  const message = error instanceof Error ? error.message : String(error);

  // Our triggers raise `check_violation` (23514) or `raise_exception` (P0001)
  // with a `CODE:detail` message.
  if (code === "23514" || code === "P0001") {
    const [domainCode = "RULE_VIOLATION"] = message.split(":");
    return Errors.badRequest(message, domainCode);
  }

  if (code === "23505") {
    // A uniqueness rejection here means two writers raced on a natural key; the
    // caller should retry and will then see ALREADY_APPLIED.
    return Errors.conflict(
      constraint_name ? `Duplicate value (${constraint_name}).` : "Duplicate value.",
      "DUPLICATE",
    );
  }

  if (code === "23503") {
    return Errors.unprocessable("A referenced record does not exist.", "INVALID_REFERENCE");
  }

  if (code === "22P02") {
    return Errors.badRequest("A value could not be parsed.", "INVALID_INPUT_SYNTAX");
  }

  // 42501 while a request-scoped role is active means the RLS policy said no —
  // which for a write usually means the row is outside the caller's scope.
  if (code === "42501") {
    return Errors.forbidden("Not permitted for this row.", "SCOPE_VIOLATION");
  }

  // Anything unmapped is genuinely unexpected; keep the SQLSTATE in the log so a
  // 500 is diagnosable, without leaking it to the client.
  logger.error("db.unmapped_error", {
    sqlstate: code,
    constraint: constraint_name,
    detail,
    message,
  });

  return Errors.internal();
}
