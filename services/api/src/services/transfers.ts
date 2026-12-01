import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withRole, type Claims, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Transfers — the stock-moving state machine.
 *
 * ## The state machine is the database's
 *
 * `fn_transfer_state_guard` is a BEFORE UPDATE trigger that allows exactly:
 *
 *   DRAFT              → APPROVED | CANCELLED
 *   APPROVED           → PREPARING | CANCELLED
 *   PREPARING          → IN_TRANSIT | CANCELLED
 *   IN_TRANSIT         → PARTIALLY_RECEIVED | RECEIVED
 *   PARTIALLY_RECEIVED → PARTIALLY_RECEIVED | RECEIVED
 *
 * and raises `INVALID_STATE_TRANSITION:<table>:<from>:<to>` for anything else. It
 * also stamps the timestamp for the new state, so a caller cannot forget it or
 * forge it. This service **proposes** transitions; it never re-implements the
 * legality table. If Phase 3 adds a state, this file keeps working.
 *
 * Two consequences worth stating, because both are easy to get wrong:
 *
 * 1. **The guard does not fire when `NEW.state = OLD.state`.** A repeated
 *    `POST /approve` on an already-approved transfer is therefore a no-op at the
 *    database, not an error — this service detects that case and reports the
 *    current state instead of pretending to have done something.
 * 2. **Receiving moves stock.** `fn_transfer_post_ledger` writes the
 *    `inventory_movements` for the received quantity; nothing here touches stock.
 */

export type TransferState =
  | "DRAFT"
  | "APPROVED"
  | "PREPARING"
  | "IN_TRANSIT"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "CANCELLED";

/** Which states a given transition is allowed to start from. */
const PRECONDITIONS: Record<string, TransferState[]> = {
  APPROVED: ["DRAFT"],
  PREPARING: ["APPROVED"],
  IN_TRANSIT: ["PREPARING"],
  in_transit_receive: ["IN_TRANSIT", "PARTIALLY_RECEIVED"],
  RECEIVED: ["IN_TRANSIT", "PARTIALLY_RECEIVED"],
  CANCELLED: ["DRAFT", "APPROVED", "PREPARING"],
};

export interface TransferLineInput {
  variant_id: string;
  qty: number;
  unit_cost?: number;
}

export interface CreateTransferInput {
  client_uuid: string;
  source_warehouse_id: string;
  destination_warehouse_id: string;
  lines: TransferLineInput[];
  note?: string | null;
  device_id?: string | null;
  happened_at_device?: string;
}

export interface ReceiveLineInput {
  line_id: string;
  qty_received: number;
}

export interface TransferRow {
  id: string;
  reference: string;
  company_id: string;
  source_warehouse_id: string;
  destination_warehouse_id: string;
  state: TransferState;
  requested_by: string | null;
  approved_by: string | null;
  received_by: string | null;
  approved_at: string | null;
  prepared_at: string | null;
  shipped_at: string | null;
  received_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  note: string | null;
  client_uuid: string;
  created_at: string;
}

export interface TransferLineRow {
  id: string;
  variant_id: string;
  qty_sent: number;
  qty_received: number;
  unit_cost: string | null;
}

export interface TransferDetail {
  transfer: TransferRow;
  lines: TransferLineRow[];
  movements: { id: string; variant_id: string; qty: number; reason: string }[];
}

export type TransitionResult = {
  status: "APPLIED" | "ALREADY_IN_STATE";
  transfer: TransferRow;
  lines: TransferLineRow[];
};

const TRANSFER_COLUMNS = `
  id, reference, company_id, source_warehouse_id, destination_warehouse_id,
  state::text AS state, requested_by, approved_by, received_by,
  approved_at::text, prepared_at::text, shipped_at::text, received_at::text,
  cancelled_at::text, cancel_reason, note, client_uuid, created_at::text
`;

export async function findTransfer(sql: Sql, id: string): Promise<TransferRow | null> {
  const rows = await sql<TransferRow[]>`
    SELECT ${sql.unsafe(TRANSFER_COLUMNS)} FROM transfers WHERE id = ${id}::uuid LIMIT 1
  `;
  return rows[0] ?? null;
}

async function findTransferLines(sql: Sql, id: string): Promise<TransferLineRow[]> {
  return sql<TransferLineRow[]>`
    SELECT id, variant_id, qty_sent, qty_received, unit_cost::text
      FROM transfer_lines
     WHERE transfer_id = ${id}::uuid
     ORDER BY created_at, id
  `;
}

async function findTransferMovements(sql: Sql, id: string): Promise<TransferDetail["movements"]> {
  return sql`
    SELECT id, variant_id, qty, reason::text AS reason
      FROM inventory_movements
     WHERE source_entity = 'transfers' AND source_id = ${id}::uuid
     ORDER BY created_at, id
  `;
}

async function hydrate(sql: Sql, id: string): Promise<TransferDetail> {
  const transfer = await findTransfer(sql, id);
  if (!transfer) throw Errors.notFound("Transfer");
  return {
    transfer,
    lines: await findTransferLines(sql, id),
    movements: await findTransferMovements(sql, id),
  };
}

/** A warehouse belongs to exactly one branch; both ends must be in scope. */
export async function assertWarehousesInScope(
  sql: Sql,
  claims: Claims,
  sourceWarehouseId: string,
  destinationWarehouseId: string,
): Promise<void> {
  const rows = await sql<{ id: string; branch_id: string }[]>`
    SELECT id, branch_id FROM warehouses
     WHERE id IN (${sourceWarehouseId}::uuid, ${destinationWarehouseId}::uuid)
  `;
  if (rows.length !== 2) {
    throw Errors.unprocessable("Unknown warehouse.", "INVALID_REFERENCE");
  }
  const branchIds = claims.app_metadata.branch_ids;
  const companyWide =
    claims.app_metadata.is_owner === true ||
    claims.app_metadata.roles.some((r) => r === "SYS_ADMIN" || r === "SYS_SUPER_ADMIN");
  for (const row of rows) {
    if (!companyWide && !branchIds.includes(row.branch_id)) {
      throw Errors.forbidden(
        `Warehouse ${row.id} belongs to a branch outside your scope.`,
        "SCOPE_VIOLATION",
      );
    }
  }
  if (sourceWarehouseId === destinationWarehouseId) {
    throw Errors.badRequest(
      "Source and destination warehouses must differ.",
      "TRANSFER_SAME_WAREHOUSE",
    );
  }
}

function assertPositiveQty(lines: { qty: number }[]): void {
  if (lines.length === 0) {
    throw Errors.badRequest("A transfer needs at least one line.", "TRANSFER_NO_LINES");
  }
  if (lines.some((l) => l.qty <= 0)) {
    throw Errors.badRequest("Every line quantity must be positive.", "TRANSFER_QTY_INVALID");
  }
}

/**
 * Create a transfer in DRAFT.
 *
 * The reference is derived from the sequence of that day, inside the same
 * transaction, so two concurrent creates cannot collide.
 */
export async function createTransfer(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  input: CreateTransferInput,
): Promise<TransferDetail> {
  assertPositiveQty(input.lines);

  try {
    return await withRole(env, claims, async (sql) => {
      // One call. `fn_create_transfer` validates the warehouses against the JWT,
      // allocates the per-day reference and inserts header + lines as its owner,
      // because `transfers_write` only admits the owner or a sys admin — and the
      // people who move stock are branch managers and warehouse keepers.
      const rows = await sql<{ transfer_id: string; reference: string; state: string }[]>`
        SELECT * FROM fn_create_transfer(
          ${input.source_warehouse_id}::uuid,
          ${input.destination_warehouse_id}::uuid,
          ${sql.json(input.lines as never)}::jsonb,
          ${input.note ?? null},
          ${input.device_id ?? null}::uuid,
          ${input.client_uuid}::uuid
        )
      `;
      const row = rows[0];
      if (!row) throw Errors.internal("fn_create_transfer returned no row.");
      return hydrate(sql, row.transfer_id);
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/**
 * Move a transfer to `target`, if the machine allows it from the current state.
 *
 * Returns ALREADY_IN_STATE when the transfer is already there, so a retried
 * button press is a success rather than an error. `apply` runs after the state
 * change and before commit, for the transitions that carry data (receiving).
 */
async function transition(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  transferId: string,
  target: TransferState,
  preconditionKey: string,
  apply?: (sql: Sql, current: TransferRow) => Promise<void>,
): Promise<TransitionResult> {
  try {
    return await withRole(env, claims, async (sql) => {
      // SELECT … FOR UPDATE: two concurrent transitions on one transfer are
      // serialised here, so the second sees the first's result and the ledger is
      // applied once.
      const locked = await sql<{ id: string }[]>`
        SELECT id FROM transfers WHERE id = ${transferId}::uuid FOR UPDATE
      `;
      if (!locked[0]) throw Errors.notFound("Transfer");

      const current = await findTransfer(sql, transferId);
      if (!current) throw Errors.notFound("Transfer");

      if (current.state === target) {
        return {
          status: "ALREADY_IN_STATE" as const,
          transfer: current,
          lines: await findTransferLines(sql, transferId),
        };
      }

      const allowedFrom = PRECONDITIONS[preconditionKey];
      if (!allowedFrom || !allowedFrom.includes(current.state)) {
        // Name the transition, so a client log says exactly what was refused.
        throw Errors.badRequest(
          `Cannot move a transfer from ${current.state} to ${target}.`,
          "INVALID_STATE_TRANSITION",
        );
      }

      if (apply) await apply(sql, current);

      return {
        status: "APPLIED" as const,
        transfer: await hydrate(sql, transferId).then((d) => d.transfer),
        lines: await findTransferLines(sql, transferId),
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

export function approveTransfer(env: Pick<Bindings, "DATABASE_URL">, claims: Claims, id: string) {
  return transition(env, claims, id, "APPROVED", "APPROVED", async (sql) => {
    // The state change is performed by the SECURITY DEFINER orchestrator, which
    // re-checks the caller's scope from the JWT and lets `fn_transfer_state_guard`
    // decide legality. A raw UPDATE here would be refused: `authenticated` has no
    // write policy on `transfers`.
    await sql`SELECT * FROM fn_transfer_approve(${id}::uuid)`;
  });
}

export function prepareTransfer(env: Pick<Bindings, "DATABASE_URL">, claims: Claims, id: string) {
  return transition(env, claims, id, "PREPARING", "PREPARING", async (sql) => {
    await sql`SELECT * FROM fn_transfer_transition(${id}::uuid, 'PREPARING'::transfer_state)`;
  });
}

export function shipTransfer(env: Pick<Bindings, "DATABASE_URL">, claims: Claims, id: string) {
  return transition(env, claims, id, "IN_TRANSIT", "IN_TRANSIT", async (sql) => {
    await sql`SELECT * FROM fn_transfer_ship(${id}::uuid)`;
  });
}

export function cancelTransfer(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  id: string,
  reason: string,
) {
  return transition(env, claims, id, "CANCELLED", "CANCELLED", async (sql) => {
    await sql`SELECT * FROM fn_transfer_cancel(${id}::uuid, ${reason})`;
  });
}

/**
 * Receive stock.
 *
 * `lines` may be partial when `transfers.allow_partial_receive` is on: each line
 * accumulates into `qty_received`, and the transfer becomes PARTIALLY_RECEIVED if
 * anything is still outstanding, RECEIVED when every line is complete. The ledger
 * rows are written by `fn_transfer_post_ledger` off the UPDATE, so the stock
 * movement and the counters cannot disagree.
 */
export async function receiveTransfer(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  id: string,
  lines: ReceiveLineInput[],
): Promise<TransitionResult> {
  if (lines.length === 0) {
    throw Errors.badRequest("A receive needs at least one line.", "RECEIVE_NO_LINES");
  }
  if (lines.some((l) => l.qty_received < 0)) {
    throw Errors.badRequest("Received quantity cannot be negative.", "RECEIVE_QTY_INVALID");
  }

  try {
    return await withRole(env, claims, async (sql) => {
      // Delegated. `fn_transfer_receive` locks the transfer, validates the lines
      // against what was sent, accumulates the counters, decides PARTIALLY_RECEIVED
      // vs RECEIVED, and lets the Phase-3 trigger write the ledger. Re-implementing
      // that here would be a second copy of the same rules.
      const result = await sql<{ transfer_id: string; status: string; state: string }[]>`
        SELECT * FROM fn_transfer_receive(
          ${id}::uuid,
          ${sql.json(lines as never)}::jsonb
        )
      `;
      const row = result[0];
      if (!row) throw Errors.internal("fn_transfer_receive returned no row.");

      return {
        status: row.status === "ALREADY_IN_STATE" ? ("ALREADY_IN_STATE" as const) : ("APPLIED" as const),
        transfer: await hydrate(sql, id).then((d) => d.transfer),
        lines: await findTransferLines(sql, id),
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

export async function getTransfer(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  id: string,
): Promise<TransferDetail> {
  return withRole(env, claims, (sql) => hydrate(sql, id));
}
