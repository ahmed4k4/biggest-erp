import { describe, expect, it } from "vitest";
import {
  allowedNextStates,
  canTransition,
  invalidTransitionCode,
  TRANSFER_STATES,
  type TransferState,
} from "../transfer-state";

/**
 * The transition table, restated independently of the implementation.
 *
 * If this list and `transfer-state.ts` disagree, the test fails — which is the
 * point: the database trigger is a third copy, and all three must agree.
 */
const ALLOWED: ReadonlyArray<readonly [TransferState, TransferState]> = [
  ["DRAFT", "APPROVED"],
  ["DRAFT", "CANCELLED"],
  ["APPROVED", "PREPARING"],
  ["APPROVED", "CANCELLED"],
  ["PREPARING", "IN_TRANSIT"],
  ["PREPARING", "CANCELLED"],
  ["IN_TRANSIT", "PARTIALLY_RECEIVED"],
  ["IN_TRANSIT", "RECEIVED"],
  ["PARTIALLY_RECEIVED", "PARTIALLY_RECEIVED"],
  ["PARTIALLY_RECEIVED", "RECEIVED"],
];

function isAllowed(from: TransferState, to: TransferState): boolean {
  return ALLOWED.some(([f, t]) => f === from && t === to);
}

describe("canTransition", () => {
  it("accepts every allowed pair", () => {
    for (const [from, to] of ALLOWED) {
      expect(canTransition(from, to), `${from} -> ${to}`).toEqual({ ok: true });
    }
  });

  it("refuses every forbidden pair with the exact database code", () => {
    let checked = 0;
    for (const from of TRANSFER_STATES) {
      for (const to of TRANSFER_STATES) {
        if (isAllowed(from, to)) continue;
        checked += 1;
        expect(canTransition(from, to)).toEqual({
          ok: false,
          code: `INVALID_STATE_TRANSITION:transfers:${from}:${to}`,
        });
      }
    }
    // 7 states -> 49 pairs, of which 10 are allowed.
    expect(checked).toBe(TRANSFER_STATES.length ** 2 - ALLOWED.length);
  });

  it("refuses DRAFT -> RECEIVED (the skipped pipeline)", () => {
    expect(canTransition("DRAFT", "RECEIVED")).toEqual({
      ok: false,
      code: "INVALID_STATE_TRANSITION:transfers:DRAFT:RECEIVED",
    });
  });

  it("refuses every move out of a terminal state", () => {
    for (const from of ["RECEIVED", "CANCELLED"] as const) {
      for (const to of TRANSFER_STATES) {
        expect(canTransition(from, to).ok).toBe(false);
      }
    }
  });

  it("treats a no-op as refused, except a repeat partial receipt", () => {
    expect(canTransition("DRAFT", "DRAFT").ok).toBe(false);
    expect(canTransition("PARTIALLY_RECEIVED", "PARTIALLY_RECEIVED").ok).toBe(true);
  });

  it("uses the caller-supplied table name in the code", () => {
    expect(invalidTransitionCode("DRAFT", "RECEIVED", "purchase_orders")).toBe(
      "INVALID_STATE_TRANSITION:purchase_orders:DRAFT:RECEIVED",
    );
  });
});

describe("allowedNextStates", () => {
  it("lists exactly the reachable states", () => {
    expect(allowedNextStates("DRAFT")).toEqual(["APPROVED", "CANCELLED"]);
    expect(allowedNextStates("PARTIALLY_RECEIVED")).toEqual(["PARTIALLY_RECEIVED", "RECEIVED"]);
    expect(allowedNextStates("RECEIVED")).toEqual([]);
    expect(allowedNextStates("CANCELLED")).toEqual([]);
  });

  it("is consistent with canTransition for every state", () => {
    for (const from of TRANSFER_STATES) {
      for (const to of TRANSFER_STATES) {
        const listed = allowedNextStates(from).includes(to);
        expect(listed, `${from} -> ${to}`).toBe(canTransition(from, to).ok);
      }
    }
  });

  it("degrades safely when a state arrives from the wire that is not in the table", () => {
    // A row deserialised from an old client (or a corrupted sync payload) can
    // carry a state this build does not know. It must be refused, never thrown.
    const unknown = "ARCHIVED" as unknown as TransferState;
    expect(allowedNextStates(unknown)).toEqual([]);
    expect(canTransition(unknown, "DRAFT")).toEqual({
      ok: false,
      code: "INVALID_STATE_TRANSITION:transfers:ARCHIVED:DRAFT",
    });
    expect(canTransition("DRAFT", unknown).ok).toBe(false);
  });
});
