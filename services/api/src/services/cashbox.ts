import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withRole, type Claims, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Cashbox — close a till session.
 *
 * ## What lives where
 *
 * The money is **entirely** Phase 3's:
 *
 * - `fn_cashbox_expected_balance(session)` (invariant 14) decides what the drawer
 *   *should* hold.
 * - `close_cashbox_session(...)` takes the row lock and writes the closing columns.
 *
 * `fn_close_cashbox` (0022) is the authorised entry point around them: it checks
 * the caller's tenant and branch scope, applies the `cashbox.close_requires_zero_diff`
 * policy, and delegates. This module does not add arithmetic of its own — a second
 * implementation of money agrees with the first until it does not.
 *
 * ## Why the API role needs an orchestrator at all
 *
 * The Worker runs as `SET LOCAL ROLE authenticated` (D-49) and `cashbox_sessions`
 * has no UPDATE policy for that role, so a direct UPDATE is refused. That is the
 * same gap Q2 found for sales; the answer is the same (D-60).
 */

export interface CashboxCloseResult {
  status: "CLOSED" | "ALREADY_CLOSED";
  session: CashboxSessionRow;
  summary: {
    opening_balance: string;
    expected_closing: string;
    counted_closing: string | null;
    difference: string | null;
  };
}

export interface CashboxSessionRow {
  id: string;
  branch_id: string;
  cashbox_id: string;
  opening_balance: string;
  expected_closing: string;
  counted_closing: string | null;
  difference: string | null;
  opened_at: string;
  closed_at: string | null;
}

/**
 * Roles allowed to close a till.
 *
 * This mirrors `cashbox.write` in the RBAC matrix, which is the authority: the
 * route already gates on that permission, so this check is only here to give the
 * *service* the same rule when it is called directly (e.g. from sync push). Note
 * ACCOUNTANT deliberately has `cashbox.read` but **not** `cashbox.write` — an
 * accountant may see a till but not close one, so it must not appear below.
 */
const CLOSING_ROLES = new Set(["BRANCH_MANAGER", "SYS_ADMIN", "SYS_SUPER_ADMIN"]);

const SESSION_COLUMNS = `
  id, branch_id, cashbox_id,
  opening_balance::text  AS opening_balance,
  expected_closing::text AS expected_closing,
  counted_closing::text  AS counted_closing,
  difference::text       AS difference,
  opened_at::text        AS opened_at,
  closed_at::text        AS closed_at
`;

export async function findSession(sql: Sql, sessionId: string): Promise<CashboxSessionRow | null> {
  const rows = await sql<CashboxSessionRow[]>`
    SELECT ${sql.unsafe(SESSION_COLUMNS)}
      FROM cashbox_sessions
     WHERE id = ${sessionId}::uuid
     LIMIT 1
  `;
  return rows[0] ?? null;
}

/**
 * Close a session.
 *
 * Authorisation is enforced twice on purpose: here so the client gets a named 403,
 * and inside `fn_close_cashbox` so that bypassing this module gains nothing.
 */
export async function closeCashbox(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  sessionId: string,
  countedBalance: number,
): Promise<CashboxCloseResult> {
  const roles = claims.app_metadata.roles;
  const allowed = claims.app_metadata.is_owner === true || roles.some((r) => CLOSING_ROLES.has(r));
  if (!allowed) {
    throw Errors.forbidden("Only a branch manager may close a session.", "CLOSE_FORBIDDEN");
  }

  try {
    return await withRole(env, claims, async (sql) => {
      const rows = await sql<{ session_id: string; status: string; difference: string }[]>`
        SELECT * FROM fn_close_cashbox(${sessionId}::uuid, ${countedBalance}::bigint)
      `;
      const row = rows[0];
      if (!row) throw Errors.internal("fn_close_cashbox returned no row.");

      const session = await findSession(sql, row.session_id);
      if (!session) throw Errors.notFound("Cashbox session");

      return {
        status: row.status === "ALREADY_CLOSED" ? "ALREADY_CLOSED" : "CLOSED",
        session,
        summary: {
          opening_balance: session.opening_balance,
          expected_closing: session.expected_closing,
          counted_closing: session.counted_closing,
          difference: row.difference,
        },
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/* ───────────────────────────── report ──────────────────────────────────── */

export interface CashboxReport {
  session_id: string;
  branch_id: string;
  cashbox_id: string;
  opened_at: string;
  closed_at: string | null;
  is_open: boolean;
  opening_balance: string;
  expected_cash: string;
  counted_closing: string | null;
  difference: string | null;
  sales_count: number;
  returns_count: number;
  expenses_count: number;
  breakdown: { kind: string; count: number; amount: string }[];
}

/** Roles that may read a till's report. Mirrors `cashbox.read`. */
const REPORT_ROLES = new Set(["BRANCH_MANAGER", "ACCOUNTANT", "SYS_ADMIN", "SYS_SUPER_ADMIN"]);

/**
 * The whole report in one call.
 *
 * `fn_cashbox_report` is one `SECURITY DEFINER` function returning one JSON
 * document, replacing the five queries plus one-per-kind that the POS screen used
 * to issue. The scope check is inside the function; this wrapper exists so the
 * route gets a typed object and a 403 shaped like the rest of the API.
 */
export async function cashboxReport(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  sessionId: string,
): Promise<CashboxReport> {
  const allowed =
    claims.app_metadata.is_owner === true || claims.app_metadata.roles.some((r) => REPORT_ROLES.has(r));
  if (!allowed) {
    throw Errors.forbidden("Only a branch manager or an accountant may read a till report.", "REPORT_FORBIDDEN");
  }

  try {
    return await withRole(env, claims, async (sql) => {
      const rows = await sql<{ report: CashboxReport }[]>`
        SELECT fn_cashbox_report(${sessionId}::uuid) AS report
      `;
      const report = rows[0]?.report;
      if (!report) throw Errors.notFound("Cashbox session");
      return report;
    });
  } catch (error) {
    throw asApiError(error);
  }
}
