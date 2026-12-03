import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requireAnyPermission } from "../rbac/middleware";
import { limitWrite } from "../middleware/rate-limit";
import { correctAttendance } from "../services/attendance";

/**
 * Attendance — correct a punch (Phase 5 Part 2).
 *
 * The gate admits either permission because the matrix is deliberately disjoint:
 * a BRANCH_MANAGER holds `attendance.write_own_branch` (anyone in their branch) and
 * a CASHIER holds `attendance.write_own` (themselves), and neither implies the
 * other. `fn_correct_attendance` then decides the actual rule — whose punch, on
 * which day — because that is a property of the row, not of the role.
 */
export const attendanceRoutes = new Hono<AppEnv>();

const EventIdParam = z.object({ id: z.string().uuid() });

const CorrectBody = z.object({
  /** The corrected instant. Omitted means "same moment, different record". */
  happened_at: z.string().datetime().optional(),
  kind: z.enum(["IN", "OUT"]).optional(),
  client_uuid: z.string().uuid(),
  /**
   * Minimum 10, stricter than the table's 5. An audit trail whose entries read
   * "fix" carries no information about why a punch was changed.
   */
  reason: z.string().min(10).max(500),
});

const IdempotencyHeader = z.object({
  "x-idempotency-key": z.string().min(1).max(255),
});

attendanceRoutes.post(
  "/:id/correct",
  requireAuth,
  requireAnyPermission(["attendance.write_own", "attendance.write_own_branch"]),
  zValidator("param", EventIdParam, validationHook),
  zValidator("header", IdempotencyHeader, validationHook),
  zValidator("json", CorrectBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");

    await limitWrite(c.env.RATELIMIT_KV, claims.app_metadata.user_id, "attendance", 60);

    const result = await correctAttendance(c.env, claims, id, body);

    // A replay is a success, like ALREADY_APPLIED on a sale: the device's intent
    // ("this punch is corrected") is satisfied either way.
    return c.json(result, 200);
  },
);
