import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withRole, type Claims, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Attendance — correct a punch.
 *
 * ## The invariant this must not break
 *
 * `attendance_events` is append-only (invariant 10). A correction is therefore a
 * **new row** pointing at the original, never an UPDATE. Phase 3's
 * `trg_attendance_events_append_only` refuses UPDATE/DELETE outright, and
 * `trg_attendance_correction_guard` refuses a correction that changes the user,
 * branch or kind. So this module cannot "edit history" even by accident — the
 * database will not let it.
 *
 * ## Where the authorisation lives
 *
 * In `fn_correct_attendance` (0023), because it must hold for every caller —
 * the direct route, the sync replay, and anything added later. This module adds
 * the cheap pre-check that turns a refusal into a named 403 instead of a 400.
 */

export interface AttendanceCorrectionResult {
  status: "CORRECTED" | "ALREADY_APPLIED";
  event: AttendanceEventRow;
}

export interface AttendanceEventRow {
  id: string;
  user_id: string;
  branch_id: string;
  kind: string;
  work_date: string;
  happened_at_device: string;
  correction_of_id: string | null;
  correction_reason: string | null;
}

const EVENT_COLUMNS = `
  id, user_id, branch_id, kind::text AS kind, work_date,
  happened_at_device::text AS happened_at_device,
  correction_of_id,
  correction_reason
`;

export async function findEvent(sql: Sql, id: string): Promise<AttendanceEventRow | null> {
  const rows = await sql<AttendanceEventRow[]>`
    SELECT ${sql.unsafe(EVENT_COLUMNS)} FROM attendance_events WHERE id = ${id}::uuid LIMIT 1
  `;
  return rows[0] ?? null;
}

/** Roles that may correct another user's punch. Mirrors `attendance.correct` (D-48). */
const MANAGER_ROLES = new Set(["BRANCH_MANAGER", "SYS_ADMIN", "SYS_SUPER_ADMIN"]);

export async function correctAttendance(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  eventId: string,
  body: { happened_at?: string; reason: string; client_uuid: string },
): Promise<AttendanceCorrectionResult> {
  // Cheap pre-check: a wrong-shaped request should not reach the database at all.
  if (body.reason.trim().length < 10) {
    throw Errors.badRequest(
      "A correction needs a reason of at least 10 characters.",
      "CORRECTION_REASON_TOO_SHORT",
    );
  }

  try {
    return await withRole(env, claims, async (sql) => {
      // Read first, so the 403 is specific (not mine / not today / not my branch)
      // rather than a generic refusal from the function.
      const original = await findEvent(sql, eventId);
      if (!original) {
        throw Errors.forbidden("That attendance event is not in your scope.", "SCOPE_VIOLATION");
      }

      const isManager =
        claims.app_metadata.is_owner === true ||
        claims.app_metadata.roles.some((r) => MANAGER_ROLES.has(r));

      if (!isManager) {
        if (original.user_id !== claims.app_metadata.user_id) {
          throw Errors.forbidden(
            "Only a manager may correct another user's attendance.",
            "CORRECTION_FORBIDDEN",
          );
        }
        const today = new Date().toISOString().slice(0, 10);
        if (original.work_date !== today) {
          throw Errors.forbidden(
            "You may only correct your own attendance for today.",
            "CORRECTION_FORBIDDEN",
          );
        }
      }

      const payload = body.happened_at ? { happened_at: body.happened_at } : {};

      const rows = await sql<{ new_event_id: string; status: string }[]>`
        SELECT * FROM fn_correct_attendance(
          ${eventId}::uuid, ${sql.json(payload)}, ${body.reason}, ${body.client_uuid}::uuid)
      `;
      const row = rows[0];
      if (!row) throw Errors.internal("fn_correct_attendance returned no row.");

      const event = await findEvent(sql, row.new_event_id);
      if (!event) throw Errors.internal("The correction row vanished.");

      return {
        status: row.status === "ALREADY_APPLIED" ? "ALREADY_APPLIED" : "CORRECTED",
        event,
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}
