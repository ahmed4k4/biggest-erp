import { index, integer, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import { attendanceKindEnum, attendanceStatusEnum, createdAt, updatedAt } from "../_columns";
import { branches, companies, devices, users } from "../foundation";

/**
 * Attendance — spec §4.9.
 *
 * Events are APPEND ONLY (invariant 10). A correction is a *new* event that
 * points at the one it corrects and carries a reason and an approver
 * (invariant 11); the original row is never edited — «ولا يُعدَّل السجل الأصلي».
 *
 * Both clocks are mandatory: `happened_at_device` is what the terminal saw and
 * `happened_at_server` is what the cloud recorded. Offline, they diverge, and
 * that divergence is the audit trail (§4.9: «يُؤخذ من الجهاز مع علامة وقت الجهاز
 * وتُراجع عند المزامنة»).
 *
 * `points` is denormalised from `attendance_status` at write time using the
 * settings values (D-40): points are configurable, so a later settings change
 * must not retroactively rewrite a month that has already been reported.
 */

export const attendanceEvents = pgTable(
  "attendance_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "restrict" }),

    kind: attendanceKindEnum("kind").notNull(),
    status: attendanceStatusEnum("status").notNull(),
    /** Configurable, copied at write time (see the file header). */
    points: integer("points").notNull().default(0),

    happenedAtDevice: timestamp("happened_at_device", { withTimezone: true }).notNull(),
    happenedAtServer: timestamp("happened_at_server", { withTimezone: true })
      .notNull()
      .defaultNow(),

    /** Set when this row corrects an earlier event (invariant 11). */
    correctionOfId: uuid("correction_of_id"),
    correctionReason: text("correction_reason"),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),

    /** The employee's local calendar day, for the "one IN per day" rule. */
    workDate: text("work_date").notNull(),

    clientUuid: uuid("client_uuid").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("attendance_events_client_uuid_uq").on(table.clientUuid),
    // The day board: one row per employee, ordered by time.
    index("attendance_events_user_day_idx").on(
      table.userId,
      table.workDate,
      table.happenedAtDevice,
    ),
    index("attendance_events_branch_day_idx").on(table.branchId, table.workDate),
    index("attendance_events_correction_idx").on(table.correctionOfId),
    index("attendance_events_company_idx").on(table.companyId),
    index("attendance_events_device_idx").on(table.deviceId),
  ],
);
