/**
 * Transfer state machine — the client-side mirror of
 * `trg_transfer_state_guard` in `0009_transaction_invariants.sql`.
 *
 * Two copies exist on purpose: the database is the authority (it can refuse a
 * write from any client), and this one lets the UI grey out a button without a
 * round-trip. They are kept honest by sharing the same transition table and the
 * same error code, which `canTransition` returns for every refusal.
 *
 * Pure: no I/O, no clock, no environment. Safe in the browser, in Electron and
 * in a Node test.
 */

export const TRANSFER_STATES = [
  "DRAFT",
  "APPROVED",
  "PREPARING",
  "IN_TRANSIT",
  "PARTIALLY_RECEIVED",
  "RECEIVED",
  "CANCELLED",
] as const;

export type TransferState = (typeof TRANSFER_STATES)[number];

/**
 * The complete transition table. Anything not listed here is refused.
 *
 * Read the entries as "from → [allowed destinations]". `PARTIALLY_RECEIVED →
 * PARTIALLY_RECEIVED` is present because a second receipt of a third line is
 * still a partial receipt and must be idempotent at the state level.
 */
const TRANSITIONS: Readonly<Record<TransferState, readonly TransferState[]>> = {
  DRAFT: ["APPROVED", "CANCELLED"],
  APPROVED: ["PREPARING", "CANCELLED"],
  PREPARING: ["IN_TRANSIT", "CANCELLED"],
  IN_TRANSIT: ["PARTIALLY_RECEIVED", "RECEIVED"],
  PARTIALLY_RECEIVED: ["PARTIALLY_RECEIVED", "RECEIVED"],
  RECEIVED: [],
  CANCELLED: [],
};

export type TransitionResult = { ok: true } | { ok: false; code: string };

/** The exact error code the database raises, so callers handle one shape. */
export function invalidTransitionCode(
  from: TransferState,
  to: TransferState,
  table = "transfers",
): string {
  return `INVALID_STATE_TRANSITION:${table}:${from}:${to}`;
}

/**
 * Can a transfer move from `from` to `to`?
 *
 * A no-op (`from === to`) is refused for every state EXCEPT `PARTIALLY_RECEIVED`:
 * a second partial receipt does not change the state, and the database trigger
 * returns early on an unchanged state. Reporting that as a refusal would make the
 * UI block a legitimate second receipt, so the two copies agree explicitly.
 */
export function canTransition(from: TransferState, to: TransferState): TransitionResult {
  if (from === to) {
    return from === "PARTIALLY_RECEIVED"
      ? { ok: true }
      : { ok: false, code: invalidTransitionCode(from, to) };
  }

  const allowed = TRANSITIONS[from];
  if (!allowed) {
    return { ok: false, code: invalidTransitionCode(from, to) };
  }

  if (!allowed.includes(to)) {
    return { ok: false, code: invalidTransitionCode(from, to) };
  }

  return { ok: true };
}

/** Everything reachable from a state — what a UI should render as buttons. */
export function allowedNextStates(from: TransferState): readonly TransferState[] {
  return TRANSITIONS[from] ?? [];
}

/** The timestamp column a destination state must set. */
export const STATE_TIMESTAMP: Readonly<Partial<Record<TransferState, string>>> = {
  APPROVED: "approved_at",
  PREPARING: "prepared_at",
  IN_TRANSIT: "shipped_at",
  RECEIVED: "received_at",
  CANCELLED: "cancelled_at",
};
