import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withRole, type Claims, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Returns — refund part or all of a posted sale.
 *
 * ## Why almost nothing is enforced here
 *
 * Every rule (window, over-return, branch scope, stock restoration) lives in
 * `fn_process_return` (migration 0027), because `return_documents` and
 * `return_lines` have **no Phase-3 guards** — there is no trigger to fall back on.
 * A second implementation in this file would be a second source of truth for money,
 * and the two would disagree the first time one changed.
 *
 * This module therefore: normalises the shape, calls once, and adds the read path.
 */

export interface ReturnResult {
  status: "APPLIED" | "ALREADY_APPLIED";
  return: ReturnRow;
}

export interface ReturnRow {
  id: string;
  reference: string;
  sale_id: string;
  branch_id: string;
  total_refund: string;
  reason: string;
  created_at: string;
  lines: ReturnLineRow[];
}

export interface ReturnLineRow {
  id: string;
  sale_line_id: string;
  variant_id: string;
  qty: number;
  refund_amount: string;
}

export interface ReturnInput {
  lines: { sale_line_id: string; qty: number }[];
  reason: string;
  client_uuid: string;
}

export async function findReturn(sql: Sql, id: string): Promise<ReturnRow | null> {
  const docs = await sql<Omit<ReturnRow, "lines">[]>`
    SELECT id, reference, sale_id, branch_id, total_refund::text, reason, created_at::text
      FROM return_documents WHERE id = ${id}::uuid LIMIT 1
  `;
  const doc = docs[0];
  if (!doc) return null;

  const lines = await sql<ReturnLineRow[]>`
    SELECT id, sale_line_id, variant_id, qty::int AS qty, refund_amount::text
      FROM return_lines WHERE return_id = ${id}::uuid ORDER BY id
  `;

  return { ...doc, lines };
}

export async function processReturn(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  saleId: string,
  input: ReturnInput,
): Promise<ReturnResult> {
  // Cheap shape checks only; the rules are the function's.
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw Errors.badRequest("A return needs at least one line.", "RETURN_NO_LINES");
  }
  if (input.reason.trim().length < 5) {
    throw Errors.badRequest(
      "A return needs a reason of at least 5 characters.",
      "RETURN_REASON_REQUIRED",
    );
  }

  try {
    return await withRole(env, claims, async (sql) => {
      const rows = await sql<{ return_id: string; status: string; total_refund: string }[]>`
        SELECT * FROM fn_process_return(
          ${saleId}::uuid, ${sql.json(input.lines)}, ${input.reason}, ${input.client_uuid}::uuid)
      `;
      const row = rows[0];
      if (!row) throw Errors.internal("fn_process_return returned no row.");

      const doc = await findReturn(sql, row.return_id);
      if (!doc) throw Errors.internal("The return document vanished.");

      return {
        status: row.status === "ALREADY_APPLIED" ? "ALREADY_APPLIED" : "APPLIED",
        return: doc,
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/** Read one return in the caller's scope. */
export async function getReturn(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  id: string,
): Promise<ReturnRow> {
  try {
    return await withRole(env, claims, async (sql) => {
      const doc = await findReturn(sql, id);
      if (!doc) throw Errors.notFound("Return");
      return doc;
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/** All returns for one sale, newest first. */
export async function listReturnsForSale(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  saleId: string,
): Promise<ReturnRow[]> {
  try {
    return await withRole(env, claims, async (sql) => {
      const ids = await sql<{ id: string }[]>`
        SELECT id FROM return_documents WHERE sale_id = ${saleId}::uuid
         ORDER BY created_at DESC
      `;
      const out: ReturnRow[] = [];
      for (const { id } of ids) {
        const doc = await findReturn(sql, id);
        if (doc) out.push(doc);
      }
      return out;
    });
  } catch (error) {
    throw asApiError(error);
  }
}
