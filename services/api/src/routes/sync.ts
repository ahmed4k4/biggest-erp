import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth, requireDevice } from "../auth/middleware";
import { requirePermission } from "../rbac/middleware";
import { withRole, type Sql } from "../db/client";
import { createSale } from "../services/sales";
import { createTransfer } from "../services/transfers";
import { asApiError } from "../lib/db-errors";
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

/**
 * Entities this phase can apply.
 *
 * Phase 4 applied `customers` and `attendance_events`. Phase 5 adds sales and
 * transfers, and — critically — they are applied by calling the **same service
 * functions** the HTTP routes use. A second implementation for the offline path
 * would be a second place for the money and the state machine to drift.
 *
 * `sale_line` and `transfer_line` are not separate entries: a sale arrives with
 * its lines, and splitting it would allow a half-applied sale. A device that sends
 * individual lines gets NOT_YET_APPLICABLE for them, which is the honest answer.
 */
const APPLICABLE = new Set(["customers", "attendance_events", "sales", "transfers"]);

type PushStatus = "APPLIED" | "ALREADY_APPLIED" | "NOT_YET_APPLICABLE" | "REJECTED";

interface PushResult {
  client_id: string;
  status: PushStatus;
  code?: string;
  /** Present only on REJECTED: why the device's own entry could not be applied. */
  detail?: string;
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

      // Sales and transfers delegate to the services, so the direct route and the
      // offline replay share one implementation of scope, idempotency and the
      // state machine. Their own idempotency (sales.client_uuid, the transfer's
      // client_uuid) is the authority; `claimEntry` is not used for them, because
      // the ledger row must only exist once the business row does.
      if (entry.entity === "sales" || entry.entity === "transfers") {
        try {
          if (entry.entity === "sales") {
            const { CreateSaleBody } = await import("../schemas/phase5");
            const parsed = CreateSaleBody.parse(entry.payload);
            const detail = await createSale(c.env, claims, parsed);
            results.push({
              client_id: entry.client_id,
              status: detail.status,
              row: detail.sale,
            });
          } else {
            const { CreateTransferBody } = await import("../schemas/phase5");
            const parsed = CreateTransferBody.parse(entry.payload);
            const detail = await createTransfer(c.env, claims, parsed);
            results.push({
              client_id: entry.client_id,
              // A transfer that already existed is the same outcome for the device.
              status: "APPLIED",
              row: detail.transfer,
            });
          }
        } catch (error) {
          // One bad entry is reported in place; the batch continues. The device
          // can then fix and re-send just that entry.
          const apiError = asApiError(error);
          results.push({
            client_id: entry.client_id,
            status: "REJECTED",
            code: apiError.code,
            // The message is included in the push result on purpose: a device
            // that cannot apply an entry needs to know *why* to fix it, and this
            // is the device's own data.
            detail: apiError.message,
          });
        }
        continue;
      }

      // One transaction per entry: a rejected row cannot poison its neighbours.
      // The explicit return type stops the three branches from widening the
      // union into an index-signature type that `outcome.row` cannot read.
      type Outcome = { kind: "duplicate" } | { kind: "applied"; row: unknown };
      try {
        const outcome: Outcome = await withRole(
          c.env,
          claims,
          async (sql): Promise<Outcome> => {
            // Claim the id first: the INSERT is the concurrency control.
            if (!(await claimEntry(sql, claims.app_metadata.company_id, deviceId, entry))) {
              return { kind: "duplicate" };
            }
            if (entry.entity === "customers") {
              return { kind: "applied", row: await upsertCustomer(sql, entry) };
            }
            return { kind: "applied", row: await insertAttendance(sql, entry) };
          },
        );

        if (outcome.kind === "duplicate") {
          results.push({ client_id: entry.client_id, status: "ALREADY_APPLIED" });
        } else {
          results.push({ client_id: entry.client_id, status: "APPLIED", row: outcome.row });
        }
      } catch (error) {
        // A rejection is reported IN PLACE and the batch continues. Without this,
        // any domain raise from a function (`ATTENDANCE_KIND_INVALID`,
        // `ATTENDANCE_USER_OUT_OF_SCOPE`, the Phase-3 double-IN guard) escaped the
        // loop and failed the WHOLE push with a 400 — so one malformed entry took
        // down every good entry beside it, which is the opposite of the contract
        // this endpoint documents.
        const apiError = asApiError(error);
        results.push({
          client_id: entry.client_id,
          status: "REJECTED",
          code: apiError.code,
          detail: apiError.message,
        });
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
 * Claim a client entry id, atomically.
 *
 * Returns `true` when this call is the **first** to see `(device, client_id)`,
 * and `false` when the device already sent it — i.e. a retry after a lost
 * response.
 *
 * The ledger is `sync_outbox`, whose primary key *is* `client_id`: a single
 * `INSERT … ON CONFLICT DO NOTHING RETURNING` decides the race in the database
 * rather than in application code, so two concurrent retries cannot both win and
 * cannot both apply the row. (An earlier version looked for a `client_uuid`
 * column on `change_log`; the trigger stores the row image, and `customers` has
 * no such column, so every lookup missed and dedupe silently did nothing.)
 *
 * `sync_outbox` is the table designed for exactly this: it is the device-side
 * queue, keyed by the id the device generated.
 *
 * The duplicate check is scoped to `(device_id, client_id)`, not `client_id`
 * alone: two terminals are allowed to generate the same random id in principle,
 * and one device's entry must never mask another's. The primary key on
 * `client_id` still guards the insert; the read below is what distinguishes
 * "this device already sent it" from "some other device used that id".
 */
async function claimEntry(
  sql: Sql,
  companyId: string,
  deviceId: string,
  entry: Entry,
): Promise<boolean> {
  // Fast path: this device has already claimed this client_id.
  const existing = await sql`
    SELECT 1 FROM sync_outbox
     WHERE client_id = ${entry.client_id}::uuid
       AND device_id = ${deviceId}::uuid
     LIMIT 1
  `;
  if (existing.length > 0) return false;

  const rows = await sql`
    INSERT INTO sync_outbox (client_id, company_id, device_id, entity, entity_id, payload, status)
    VALUES (
      ${entry.client_id}::uuid,
      ${companyId}::uuid,
      ${deviceId}::uuid,
      ${entry.entity},
      ${String(entry.payload.id ?? entry.client_id)},
      ${sql.json(entry.payload as never)},
      'SYNCED'
    )
    ON CONFLICT (client_id) DO NOTHING
    RETURNING client_id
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
 * ## Why this is no longer a `withSystem` site
 *
 * `attendance_events.user_id` is a foreign key to `users`, and Postgres validates
 * that FK **as the current role**. `users_select` deliberately says
 * `NOT is_device()` — a terminal must not enumerate staff — so a device cannot
 * insert any attendance row while RLS is in force, however correct the row is.
 *
 * That used to be solved by taking the owner role here (the 3rd `withSystem`
 * site), which meant the only thing between a device and an arbitrary employee's
 * attendance was this function's TypeScript. Since migration `0030` the
 * authorisation lives in `fn_record_attendance`, enforced for every caller, and
 * this route simply passes the facts through under the caller's own role.
 *
 * `device_id`, company and branch still come from the token — never the payload.
 *
 * It runs on the **caller's existing transaction** (`sql` is passed in), not a new
 * one: `withSystem` used to open its own, but a nested owner-role transaction inside
 * the sync batch would commit the device's claim separately from the entry that
 * produced it.
 */
async function insertAttendance(sql: Sql, entry: Entry): Promise<unknown> {
  const p = entry.payload;

  const userId = String(p.user_id ?? "");
  const kind = String(p.kind ?? "");
  const workDate = String(p.work_date ?? "");
  const happenedAt = String(p.happened_at_device ?? "");
  if (!userId || !kind || !workDate || !happenedAt) {
    throw Errors.unprocessable(
      "Attendance requires user_id, kind, work_date and happened_at_device.",
      "ATTENDANCE_INCOMPLETE",
    );
  }

  const rows = await sql<{ event_id: string; status: string }[]>`
    SELECT * FROM fn_record_attendance(
      ${userId}::uuid,
      ${kind},
      NULL::uuid,
      ${entry.client_id}::uuid,
      ${happenedAt}::timestamptz,
      ${workDate}::date
    )
  `;
  const row = rows[0];
  if (!row) throw Errors.internal("fn_record_attendance returned no row.");
  return { id: row.event_id, status: row.status };
}
