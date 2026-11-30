import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth, requireDevice } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import { MAX_PUSH_BATCH, SyncPullQuery, SyncPushBody } from "../schemas";
import { limitSync } from "../middleware/rate-limit";

/**
 * Sync — spec §6, D-56.
 *
 * Push: a batch of outbox entries. Phase 4 applies `customers` and
 * `attendance_events`; everything else answers NOT_YET_APPLICABLE (its write
 * endpoint is Phase 5). Idempotency is `(device_id, client_id)` in `change_log`
 * — the same entry twice is ALREADY_APPLIED, not a duplicate row.
 *
 * Pull: `change_log` since the device's cursor, filtered to its branch scope,
 * with the cursor advanced in the same transaction as the read.
 */

export const syncRoutes = new Hono<AppEnv>();

/** Entities this phase can apply. Anything else is deferred to Phase 5. */
const APPLICABLE = new Set(["customers", "attendance_events"]);

interface PushResult {
  client_id: string;
  status: "APPLIED" | "ALREADY_APPLIED" | "NOT_YET_APPLICABLE" | "REJECTED";
  code?: string;
  row?: unknown;
}

syncRoutes.post(
  "/push",
  requireAuth,
  requireDevice,
  requirePermission("sync.push"),
  zValidator("json", SyncPushBody, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const deviceId = claims.app_metadata.device_id as string;

    const { entries } = c.req.valid("json");
    if (entries.length > MAX_PUSH_BATCH) {
      throw Errors.badRequest(
        `Batch of ${entries.length} exceeds the limit of ${MAX_PUSH_BATCH}.`,
        "BATCH_TOO_LARGE",
      );
    }

    await limitSync(c.env.RATE_LIMIT_KV, deviceId, "push");

    const results: PushResult[] = [];

    for (const entry of entries) {
      if (entry.device_id !== deviceId) {
        results.push({
          client_id: entry.client_id,
          status: "REJECTED",
          code: "DEVICE_MISMATCH",
        });
        continue;
      }

      if (!APPLICABLE.has(entry.entity)) {
        results.push({
          client_id: entry.client_id,
          status: "NOT_YET_APPLICABLE",
          code: "PHASE_5",
        });
        continue;
      }

      // One transaction per entry: a bad entry cannot poison the batch.
      const outcome = await withRole(c.env, claims, async (sql) => {
        // The device's branch scope: a device token carries `branch_id`; a legacy
        // token may only carry `branch_ids[0]`. Resolve it once, here, so the
        // policy and the row agree.
        const deviceBranch =
          claims.app_metadata.branch_id ?? claims.app_metadata.branch_ids?.[0] ?? null;

        const seen = await sql<{ seq: string }[]>`
          SELECT seq FROM change_log
           WHERE company_id = ${claims.app_metadata.company_id}::uuid
             AND entity = ${entry.entity}
             AND entity_id = ${String(entry.payload.id ?? "")}
             AND payload ->> 'client_uuid' = ${entry.client_id}
           LIMIT 1
        `;
        if (seen.length > 0) return { kind: "duplicate" as const };

        if (entry.entity === "customers") {
          const row = await upsertCustomer(sql, claims.app_metadata.company_id, entry);
          return { kind: "applied" as const, row };
        }

        if (entry.entity === "attendance_events") {
          const row = await insertAttendance(
            sql,
            claims.app_metadata.company_id,
            entry,
            deviceBranch,
          );
          return { kind: "applied" as const, row };
        }

        return { kind: "unsupported" as const };
      });

      if (outcome.kind === "duplicate") {
        results.push({ client_id: entry.client_id, status: "ALREADY_APPLIED" });
      } else if (outcome.kind === "applied") {
        results.push({ client_id: entry.client_id, status: "APPLIED", row: outcome.row });
      } else {
        results.push({ client_id: entry.client_id, status: "NOT_YET_APPLICABLE", code: "PHASE_5" });
      }
    }

    return c.json({ results }, 200);
  },
);

syncRoutes.get(
  "/pull",
  requireAuth,
  requireDevice,
  requirePermission("sync.pull"),
  zValidator("query", SyncPullQuery, validationHook),
  async (c) => {
    const claims = c.get("claims");
    const deviceId = claims.app_metadata.device_id as string;
    const { cursor, limit } = c.req.valid("query");

    await limitSync(c.env.RATE_LIMIT_KV, deviceId, "pull");

    const branches = claims.app_metadata.branch_ids ?? [];

    const result = await withRole(c.env, claims, async (sql) => {
      // Fetch limit+1 so `has_more` is exact without a second count query.
      const rows = await sql<
        {
          seq: string;
          entity: string;
          entity_id: string;
          op: string;
          payload: unknown;
          branch_scope: string[] | null;
        }[]
      >`
        SELECT seq, entity, entity_id, op, payload, branch_scope
          FROM change_log
         WHERE company_id = ${claims.app_metadata.company_id}::uuid
           AND seq > ${cursor}
           AND (branch_scope IS NULL OR branch_scope && ${branches}::uuid[])
         ORDER BY seq ASC
         LIMIT ${limit + 1}
      `;

      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];
      const nextCursor = last ? Number(last.seq) : cursor;

      // Advance the cursor in the same transaction as the read.
      if (page.length > 0) {
        await sql`
          INSERT INTO device_cursors (device_id, company_id, last_seq, updated_at)
          VALUES (${deviceId}::uuid, ${claims.app_metadata.company_id}::uuid, ${nextCursor}, now())
          ON CONFLICT (device_id)
          DO UPDATE SET last_seq = greatest(device_cursors.last_seq, ${nextCursor}), updated_at = now()
        `;
      }

      return { changes: page, next_cursor: nextCursor, has_more: hasMore };
    });

    return c.json(result, 200);
  },
);

syncRoutes.get("/cursor", requireAuth, requireDevice, requirePermission("sync.pull"), async (c) => {
  const claims = c.get("claims");
  const deviceId = claims.app_metadata.device_id as string;

  const rows = await withRole(
    c.env,
    claims,
    (sql) => sql<{ last_seq: string }[]>`
    SELECT last_seq FROM device_cursors WHERE device_id = ${deviceId}::uuid LIMIT 1
  `,
  );

  return c.json({ cursor: rows[0] ? Number(rows[0].last_seq) : 0 }, 200);
});

syncRoutes.post(
  "/heartbeat",
  requireAuth,
  requireDevice,
  requirePermission("devices.heartbeat"),
  async (c) => {
    const claims = c.get("claims");
    const deviceId = claims.app_metadata.device_id as string;

    const result = await withRole(c.env, claims, async (sql) => {
      await sql`UPDATE devices SET last_seen_at = now() WHERE id = ${deviceId}::uuid`;
      const rows = await sql<{ last_seq: string }[]>`
        SELECT last_seq FROM device_cursors WHERE device_id = ${deviceId}::uuid LIMIT 1
      `;
      return {
        server_time: new Date().toISOString(),
        cursor: rows[0] ? Number(rows[0].last_seq) : 0,
      };
    });

    return c.json(result, 200);
  },
);

/* ─────────────────────────── apply helpers ─────────────────────────────── */

type SqlLike = Parameters<Parameters<typeof withRole>[2]>[0];

interface Entry {
  client_id: string;
  entity: string;
  op: string;
  payload: Record<string, unknown>;
}

/** Upsert a customer by the natural key (phone), per spec §4.11. */
async function upsertCustomer(sql: SqlLike, companyId: string, entry: Entry): Promise<unknown> {
  const p = entry.payload;
  const phone = String(p.phone ?? "");
  const phoneRaw = String(p.phone_raw ?? phone);
  const nameAr = String(p.full_name_ar ?? "");
  if (!phone || !nameAr) {
    throw Errors.unprocessable("Customer requires phone and full_name_ar.", "CUSTOMER_INCOMPLETE");
  }

  const rows = await sql`
    INSERT INTO customers (company_id, phone, phone_raw, full_name_ar, full_name_en)
    VALUES (
      ${companyId}::uuid, ${phone}, ${phoneRaw}, ${nameAr}, ${String(p.full_name_en ?? "")}
    )
    ON CONFLICT (company_id, phone) WHERE deleted_at IS NULL AND duplicate_of IS NULL
    DO UPDATE SET full_name_ar = EXCLUDED.full_name_ar,
                  full_name_en = EXCLUDED.full_name_en,
                  updated_at = now()
    RETURNING id, phone, full_name_ar, updated_at
  `;
  return rows[0];
}

/** Insert an attendance event; the append-only triggers reject duplicates. */
async function insertAttendance(
  sql: SqlLike,
  companyId: string,
  entry: Entry,
  deviceBranch: string | null,
): Promise<unknown> {
  const p = entry.payload;

  }

  // Fail with a useful message instead of an opaque RLS rejection: a device may
  // only punch for its own branch.
  if (deviceBranch && String(p.branch_id) !== deviceBranch) {
    throw Errors.forbidden(
      "A device may only submit attendance for its own branch.",
      "BRANCH_OUT_OF_SCOPE",
    );
  }
  // `sql.unsafe` with explicit casts: the tagged template asks Postgres to
  // describe the statement first, and that describe runs outside the
  // `SET LOCAL ROLE` context, so a policy referencing `current_setting` sees no
  // claims and rejects the row (see D-57). `unsafe` executes the statement in the
  // transaction that `withRole` opened, where the role and claims are live.
  const rows = (await sql.unsafe(
    `INSERT INTO attendance_events
       (company_id, branch_id, user_id, device_id, kind, status, points,
        happened_at_device, work_date, client_uuid)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::attendance_kind,
             $6::attendance_status, $7::int, $8::timestamptz, $9, $10::uuid)
     RETURNING id, kind, work_date`,
    [
      companyId,
      String(p.branch_id),
      String(p.user_id),
      String(p.device_id),
      String(p.kind),
      String(p.status ?? "ON_TIME"),
      Number(p.points ?? 0),
      String(p.happened_at_device),
      String(p.work_date),
      entry.client_id,
    ],
  )) as unknown as unknown[];
  return rows[0];
}
