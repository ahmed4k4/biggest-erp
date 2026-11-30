import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth, requireDevice } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole, type Claims, type Sql } from "../db/client";
import { Errors } from "../lib/errors";
import { MAX_PULL_LIMIT, MAX_PUSH_BATCH, SyncPullQuery, SyncPushBody } from "../schemas";
import { limitSync } from "../middleware/rate-limit";

/**
 * Sync — the branch agent's transport (spec §6).
 *
 * Push: a batch of device outbox entries. Phase 4 applies exactly two entities,
 * `customers` and `attendance_events`; every other entity answers
 * NOT_YET_APPLICABLE because its write endpoint belongs to Phase 5 (sales,
 * transfers, cash). Anything a device sends that this phase cannot apply is
 * reported per-entry rather than failing the batch.
 *
 * Pull: `change_log` rows past the device's cursor, scoped to its branches. The
 * cursor advances in the *same* transaction as the read, so a dropped response
 * re-delivers rather than skips (at-least-once, which is the only safe contract
 * for an offline device).
 *
 * Idempotency: an entry is identified by `(device_id, client_id)`. A retry after
 * a timeout returns ALREADY_APPLIED instead of writing a second row — proven by
 * the sender's own `client_uuid`, not by a server-generated id.
 */

export const syncRoutes = new Hono<AppEnv>();

/** Entities this phase can apply. Anything else is deferred to Phase 5. */
const APPLICABLE = new Set(["customers", "attendance_events"]);

type PushStatus = "APPLIED" | "ALREADY_APPLIED" | "NOT_YET_APPLICABLE" | "REJECTED";

interface PushResult {
  client_id: string;
  status: PushStatus;
  code?: string;
  row?: unknown;
}

/* ─────────────────────────────── POST /push ─────────────────────────────── */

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
    // Spec §6: a batch above the cap is a client bug, not a partial success.
    if (entries.length > MAX_PUSH_BATCH) {
      throw Errors.payloadTooLarge(
        `Batch of ${entries.length} exceeds the limit of ${MAX_PUSH_BATCH}.`,
        "BATCH_TOO_LARGE",
      );
    }

    await limitSync(c.env.RATELIMIT_KV, deviceId, "push");

    const results: PushResult[] = [];
    for (const entry of entries) {
      // A device may only submit work it performed. The schema allows any uuid,
      // so this is the check that makes it true.
      if (entry.device_id !== deviceId) {
        results.push({ client_id: entry.client_id, status: "REJECTED", code: "DEVICE_MISMATCH" });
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

      // One transaction per entry: a rejected row cannot poison its neighbours.
      // The explicit return type stops the three branches from widening the
      // union into an index-signature type that `outcome.row` cannot read.
      type Outcome = { kind: "duplicate" } | { kind: "applied"; row: unknown };
      const outcome: Outcome = await withRole(c.env, claims, async (sql): Promise<Outcome> => {
        if (await alreadyApplied(sql, claims.app_metadata.company_id, entry)) {
          return { kind: "duplicate" };
        }
        if (entry.entity === "customers") {
          return { kind: "applied", row: await upsertCustomer(sql, entry) };
        }
        return { kind: "applied", row: await insertAttendance(sql, entry, claims) };
      });

      if (outcome.kind === "duplicate") {
        results.push({ client_id: entry.client_id, status: "ALREADY_APPLIED" });
      } else {
        results.push({ client_id: entry.client_id, status: "APPLIED", row: outcome.row });
      }
    }

    return c.json({ results }, 200);
  },
);

/* ─────────────────────────────── GET /pull ──────────────────────────────── */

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

    // The brief caps a pull page at 500. The schema allows up to 1000 so the
    // value reaches this check and produces a named error instead of a generic
    // validation failure.
    if (limit > MAX_PULL_LIMIT) {
      throw Errors.badRequest(
        `Pull limit ${limit} exceeds the maximum of ${MAX_PULL_LIMIT}.`,
        "PULL_LIMIT_TOO_LARGE",
      );
    }

    await limitSync(c.env.RATELIMIT_KV, deviceId, "pull");

    const branches = claims.app_metadata.branch_ids ?? [];
    const companyId = claims.app_metadata.company_id;

    const result = await withRole(c.env, claims, async (sql) => {
      // `limit + 1` makes `has_more` exact without a second COUNT.
      const rows = await sql<ChangeRow[]>`
        SELECT seq, entity, entity_id, op, payload, branch_scope
          FROM change_log
         WHERE company_id = ${companyId}::uuid
           AND seq > ${cursor}
           AND (branch_scope IS NULL OR branch_scope && ${branches}::uuid[])
         ORDER BY seq ASC
         LIMIT ${limit + 1}
      `;

      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];
      const nextCursor = last ? Number(last.seq) : cursor;

      // Same transaction as the read: if this throws, the page is not consumed.
      if (page.length > 0) {
        await sql`
          INSERT INTO device_cursors (device_id, company_id, last_seq, updated_at)
          VALUES (${deviceId}::uuid, ${companyId}::uuid, ${nextCursor}, now())
          ON CONFLICT (device_id)
          DO UPDATE SET last_seq = greatest(device_cursors.last_seq, ${nextCursor}),
                        updated_at = now()
        `;
      }

      return {
        changes: page.map((r) => ({
          seq: Number(r.seq),
          entity: r.entity,
          entity_id: r.entity_id,
          op: r.op,
          payload: r.payload,
          branch_scope: r.branch_scope,
        })),
        next_cursor: nextCursor,
        has_more: hasMore,
      };
    });

    return c.json(result, 200);
  },
);

/* ────────────────────────────── GET /cursor ─────────────────────────────── */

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

/* ──────────────────────────── POST /heartbeat ───────────────────────────── */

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

/* ─────────────────────────── apply helpers ──────────────────────────────── */

interface ChangeRow {
  seq: string;
  entity: string;
  entity_id: string;
  op: string;
  payload: unknown;
  branch_scope: string[] | null;
}

interface Entry {
  client_id: string;
  entity: string;
  op: string;
  payload: Record<string, unknown>;
}

/**
 * Has this device already sent this entry?
 *
 * The marker is the `change_log` row the *trigger* wrote for the original insert:
 * it carries the sender's `client_uuid`, been authorised for this company, and
 * is append-only, so it cannot drift. Scoping by entity + client_uuid (rather
 * than by a server id the device does not know yet) is what makes the retry
 * safe.
 */
async function alreadyApplied(sql: Sql, companyId: string, entry: Entry): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM change_log
     WHERE company_id = ${companyId}::uuid
       AND entity = ${entry.entity}
       AND payload ->> 'client_uuid' = ${entry.client_id}
     LIMIT 1
  `;
  return rows.length > 0;
}

/** Upsert a customer by its natural key `(company_id, phone)` — spec §4.11. */
async function upsertCustomer(sql: Sql, entry: Entry): Promise<unknown> {
  const p = entry.payload;
  const phone = String(p.phone ?? "").trim();
  const nameAr = String(p.full_name_ar ?? "").trim();
  if (!phone || !nameAr) {
    throw Errors.unprocessable("Customer requires phone and full_name_ar.", "CUSTOMER_INCOMPLETE");
  }

  const phoneRaw = String(p.phone_raw ?? phone);
  const nameEn = String(p.full_name_en ?? "");

  const rows = await sql`
    INSERT INTO customers (company_id, phone, phone_raw, full_name_ar, full_name_en)
    VALUES (current_company_id(), ${phone}, ${phoneRaw}, ${nameAr}, ${nameEn})
    ON CONFLICT (company_id, phone) WHERE deleted_at IS NULL AND duplicate_of IS NULL
    DO UPDATE SET full_name_ar = EXCLUDED.full_name_ar,
                  full_name_en = EXCLUDED.full_name_en,
                  updated_at    = now()
    RETURNING id, phone, full_name_ar, updated_at
  `;
  return rows[0];
}

/**
 * Insert one attendance punch.
 *
 * Three values come from the **token**, never the payload:
 *   - `company_id` via `current_company_id()`;
 *   - `branch_id`  via `app_device_branch()` — the device's own branch;
 *   - `device_id`  from the verified claims.
 *
 * The INSERT therefore cannot target another branch or device even if the
 * payload claims one: RLS's attendance policy independently requires
 * `company_id` and `branch_id` to equal the claims, so a forged payload is
 * rejected by the database as well.
 *
 * `user_id`, `kind`, `status`, `points`, and the two clocks remain payload
 * values, because they describe *who was at the terminal and when* — the device
 * is the only party that knows them.
 */
/**
 * Run a statement with explicit casts via `sql.unsafe`.
 *
 * Why not a tagged template: postgres.js first sends a **describe** round-trip to
 * learn the parameter types, and that describe is executed outside the
 * transaction that `withRole` opened — so `current_setting('request.jwt.claims')`
 * is empty and an RLS policy rejects the statement before it even runs. Passing
 * the SQL with `$n::type` casts and a parameter array executes it inside the live
 * transaction, where the role and claims are in effect.
 */
async function insertAttendance(sql: Sql, entry: Entry, claims: Claims): Promise<unknown> {
  const p = entry.payload;

  const userId = String(p.user_id ?? "");
  const kind = String(p.kind ?? "");
  const workDate = String(p.work_date ?? "");
  const happenedAt = String(p.happened_at_device ?? "");
  const deviceId = String(claims.app_metadata.device_id ?? "");
  if (!userId || !kind || !workDate || !happenedAt || !deviceId) {
    throw Errors.unprocessable(
      "Attendance requires user_id, kind, work_date and happened_at_device.",
      "ATTENDANCE_INCOMPLETE",
    );
  }

  const rows = (await sql.unsafe(
    `INSERT INTO attendance_events
       (company_id, branch_id, user_id, device_id, kind, status, points,
        happened_at_device, work_date, client_uuid)
     VALUES (current_company_id(), app_device_branch(), $1::uuid, $2::uuid,
             $3::attendance_kind, $4::attendance_status, $5::int,
             $6::timestamptz, $7::date, $8::uuid)
     RETURNING id, kind, work_date`,
    [
      userId,
      deviceId,
      kind,
      String(p.status ?? "ON_TIME"),
      Number(p.points ?? 0),
      happenedAt,
      workDate,
      entry.client_id,
    ],
    { prepare: false },
  )) as unknown as unknown[];
  return rows[0];
}
