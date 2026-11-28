/**
 * @biggest/sync — offline-first sync protocol placeholder.
 *
 * PHASE NOTE: nothing syncs yet. This module pins the protocol decisions so
 * the branch agent and the API worker can be developed independently later.
 *
 * Model (last-writer-wins per field, with an append-only ledger):
 *
 *   branch                       cloud
 *   ──────                       ─────
 *   1. mutation lands locally
 *   2. appended to sync_outbox ──► POST /v1/sync/push   (batched, idempotent)
 *                                  ◄─ accepted ids + server cursors
 *   3. GET /v1/sync/pull?since=<cursor>
 *                                  ◄─ changed records since cursor
 *   4. applied in a SQLite txn, cursor persisted
 *
 * Invariants:
 *  - Every push carries a client-generated `mutationId`; the server dedupes on
 *    it, so a retried batch after a dropped response is harmless.
 *  - Money and stock quantities are never merged — they are *set* from the
 *    authoritative ledger (stock movements), never summed on both sides.
 *  - Clock skew is tolerated: ordering comes from server cursors, not
 *    client timestamps.
 */
import type { IsoDateTime } from "@biggest/core";

export type MutationId = string;

export type ChangeOperation = "insert" | "update" | "delete";

/** One queued write, as it travels from branch to cloud. */
export type OutboundChange = {
  mutationId: MutationId;
  entity: string;
  entityId: string;
  operation: ChangeOperation;
  /** Field-level patch, so two branches editing different fields both land. */
  patch: Record<string, unknown>;
  /** Client time, informational only. */
  clientTime: IsoDateTime;
};

export type PushRequest = {
  branchId: string;
  changes: readonly OutboundChange[];
};

export type PushResponse = {
  accepted: readonly MutationId[];
  /** Server cursors to store after a successful push. */
  cursors: Record<string, string>;
};

/** Envelope for a pull: the page plus the cursor to resume from. */
export type PullResponse<T> = {
  changes: readonly T[];
  nextCursor: string | null;
};

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export type SyncState = {
  status: SyncStatus;
  pendingChanges: number;
  lastSyncedAt: IsoDateTime | null;
  lastError: string | null;
};

/** Pure helper the UI will use; safe to ship now. */
export function isBlocking(state: SyncState): boolean {
  return state.status === "error" || state.pendingChanges > 500;
}

/** Batch size chosen to stay well under the worker's 1 MB request budget. */
export const SYNC_BATCH_SIZE = 100;
