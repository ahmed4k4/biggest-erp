import type { LocalDb, LocalSqlite } from "../db/migrate";
import { deviceState, syncOutbox } from "../db/schema";
import { and, asc, eq } from "drizzle-orm";

/**
 * The sync protocol, as the branch agent speaks it (D-80).
 *
 * ## Push — the outbox
 *
 * Every local write that the server must learn about lands in `sync_outbox` with
 * the exact body `POST /v1/sync/push` expects. The sender's only jobs are: take the
 * oldest PENDING rows, send them, and record what the server said about each one.
 *
 * The server answers **per entry** — `APPLIED`, `ALREADY_APPLIED`, `REJECTED`
 * (with a `code`) or `NOT_YET_APPLICABLE` — and that is the contract this file is
 * built around. A batch is not all-or-nothing: a `REJECTED` sale (say, the server
 * disagrees about stock) must not block the ten good sales behind it. So:
 *
 *   - APPLIED / ALREADY_APPLIED → the entry is done; mark SYNCED.
 *   - REJECTED                   → mark FAILED with the server's code. The entry
 *                                  stays for a human, because retrying a rejected
 *                                  sale forever is a silent data-loss bug.
 *   - NOT_YET_APPLICABLE         → leave PENDING and count the attempt; the entity
 *                                  may become applicable on a later server build.
 *
 * ## Pull — the change log
 *
 * `GET /v1/sync/pull?cursor=<lastSeq>` returns rows past the cursor, already scoped
 * to this device's branches. Each row is applied to the local tables, then stored
 * in `change_log` keyed by `seq`. That ordering matters: the cursor only advances
 * after the whole page is applied, so a crash mid-page re-delivers rather than
 * skips — at-least-once, which is the only safe direction for an offline device.
 *
 * ## Why nothing here touches `fetch` directly
 *
 * `HttpClient` is a two-method interface. In the app it is the real `fetch`; in the
 * tests it is a function that returns canned server responses. That is what lets
 * the whole protocol — including the failure branches — be tested without a server.
 */

export interface HttpClient {
  get(path: string): Promise<{ status: number; body: unknown }>;
  post(path: string, body: unknown): Promise<{ status: number; body: unknown }>;
}

export interface SyncConfig {
  /** e.g. `http://127.0.0.1:8787` */
  apiBase: string;
  /** The device token (`X-Storefront-Token` is NOT used here; this is a device JWT). */
  token: string;
  /** How many outbox entries to send at once. The server caps a batch at 100. */
  pushBatch?: number;
  /** Pull page size. The server caps a page at 500. */
  pullLimit?: number;
}

export interface PushOutcome {
  clientId: string;
  status: "SYNCED" | "FAILED" | "PENDING";
  code?: string;
}

export interface PushSummary {
  sent: number;
  synced: number;
  failed: number;
  pending: number;
  outcomes: PushOutcome[];
}

export interface PullSummary {
  changes: number;
  applied: number;
  nextCursor: number;
  hasMore: boolean;
}

export interface SyncStatus {
  online: boolean;
  pending: number;
  failed: number;
  lastSeq: number;
  lastPullAt: string | null;
  lastPushAt: string | null;
  lastError: string | null;
  deviceId: string | null;
  paired: boolean;
}

/** `fetch` as an `HttpClient`, with the device token and the JSON content type. */
export function createHttpClient(config: SyncConfig, fetchImpl = fetch): HttpClient {
  const base = config.apiBase.replace(/\/$/, "");
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${config.token}`,
  };
  let counter = 0;
  return {
    async get(path) {
      const res = await fetchImpl(`${base}${path}`, { headers });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    },
    async post(path, body) {
      // **Every non-GET needs `X-Idempotency-Key` (D-53), and this client used not to
      // send one** — so the API refused every push with 400 IDEMPOTENCY_KEY_REQUIRED and
      // no sale could ever sync. The unit tests missed it because they inject a fake
      // HttpClient; the Phase-11 full-loop E2E drives this real one against a real server.
      //
      // A fresh key per request is *deliberately* not the idempotency of the sync
      // protocol: that is `client_uuid`, which the server dedupes on, so a retried entry
      // is already APPLIED. This key only lets the transport be retried safely.
      counter += 1;
      const res = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: { ...headers, "X-Idempotency-Key": `sync-${Date.now()}-${counter}-${randomKey()}` },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    },
  };
}

/** A short random suffix so two tills pushing in the same millisecond cannot collide. */
function randomKey(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ─────────────────────────────── push ───────────────────────────────────── */

interface ServerPushResult {
  client_id: string;
  status: "APPLIED" | "ALREADY_APPLIED" | "NOT_YET_APPLICABLE" | "REJECTED";
  code?: string;
  detail?: string;
}

/**
 * Send PENDING outbox rows and record the server's verdict per entry.
 *
 * A network failure (throw, or a non-2xx status) increments every entry's
 * `attempts` and returns without touching statuses — the next loop tries again.
 */
export async function pushOutbox(
  sqlite: LocalSqlite,
  db: LocalDb,
  http: HttpClient,
  deviceId: string,
  batchSize = 50,
): Promise<PushSummary> {
  const pending = await db
    .select()
    .from(syncOutbox)
    .where(and(eq(syncOutbox.status, "PENDING"), eq(syncOutbox.deviceId, deviceId)))
    .orderBy(asc(syncOutbox.createdAt))
    .limit(batchSize);

  if (pending.length === 0) {
    return { sent: 0, synced: 0, failed: 0, pending: 0, outcomes: [] };
  }

  const entries = pending.map((row) => ({
    client_id: row.clientId,
    device_id: row.deviceId,
    entity: row.entity,
    op: row.op,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    client_created_at: row.createdAt,
  }));

  const now = new Date().toISOString();
  let response: { status: number; body: unknown };
  try {
    response = await http.post("/v1/sync/push", { entries });
  } catch (error) {
    bumpAttempts(
      sqlite,
      pending.map((p) => p.clientId),
      now,
      error instanceof Error ? error.message : "network",
    );
    return { sent: pending.length, synced: 0, failed: 0, pending: pending.length, outcomes: [] };
  }

  if (response.status < 200 || response.status >= 300) {
    const detail =
      typeof response.body === "object" && response.body && "detail" in response.body
        ? String((response.body as { detail: unknown }).detail)
        : `HTTP ${response.status}`;
    bumpAttempts(
      sqlite,
      pending.map((p) => p.clientId),
      now,
      detail,
    );
    return { sent: pending.length, synced: 0, failed: 0, pending: pending.length, outcomes: [] };
  }

  const results = (response.body as { results?: ServerPushResult[] }).results ?? [];
  const byId = new Map(results.map((r) => [r.client_id, r]));

  const outcomes: PushOutcome[] = [];
  const applyVerdicts = sqlite.transaction(() => {
    const markSynced = sqlite.prepare(
      `UPDATE sync_outbox SET status = 'SYNCED', attempts = attempts + 1, last_attempt_at = ?, last_error = NULL
        WHERE client_id = ?`,
    );
    const markFailed = sqlite.prepare(
      `UPDATE sync_outbox SET status = 'FAILED', attempts = attempts + 1, last_attempt_at = ?, last_error = ?
        WHERE client_id = ?`,
    );
    const notePending = sqlite.prepare(
      `UPDATE sync_outbox SET attempts = attempts + 1, last_attempt_at = ?, last_error = ?
        WHERE client_id = ?`,
    );

    for (const row of pending) {
      const verdict = byId.get(row.clientId);
      // No verdict for an entry we sent is a server bug; treat it as retryable, not
      // as success — losing a sale silently is the one outcome that is unacceptable.
      if (!verdict) {
        notePending.run(now, "NO_VERDICT", row.clientId);
        outcomes.push({ clientId: row.clientId, status: "PENDING", code: "NO_VERDICT" });
        continue;
      }
      if (verdict.status === "APPLIED" || verdict.status === "ALREADY_APPLIED") {
        markSynced.run(now, row.clientId);
        outcomes.push({ clientId: row.clientId, status: "SYNCED" });
      } else if (verdict.status === "REJECTED") {
        markFailed.run(now, verdict.code ?? "REJECTED", row.clientId);
        outcomes.push({ clientId: row.clientId, status: "FAILED", code: verdict.code });
      } else {
        notePending.run(now, verdict.code ?? "NOT_YET_APPLICABLE", row.clientId);
        outcomes.push({ clientId: row.clientId, status: "PENDING", code: verdict.code });
      }
    }
  });
  applyVerdicts();

  const synced = outcomes.filter((o) => o.status === "SYNCED").length;
  const failed = outcomes.filter((o) => o.status === "FAILED").length;
  const stillPending = outcomes.filter((o) => o.status === "PENDING").length;

  await db
    .update(deviceState)
    .set({
      lastPushAt: now,
      lastError: failed > 0 ? `${failed} entr${failed === 1 ? "y" : "ies"} rejected` : null,
    })
    .where(eq(deviceState.id, "self"));

  return { sent: pending.length, synced, failed, pending: stillPending, outcomes };
}

function bumpAttempts(sqlite: LocalSqlite, ids: string[], at: string, error: string): void {
  const stmt = sqlite.prepare(
    `UPDATE sync_outbox SET attempts = attempts + 1, last_attempt_at = ?, last_error = ? WHERE client_id = ?`,
  );
  sqlite.transaction(() => {
    for (const id of ids) stmt.run(at, error, id);
  })();
}

/* ─────────────────────────────── pull ───────────────────────────────────── */

interface ServerChange {
  seq: number;
  entity: string;
  entity_id: string;
  op: "INSERT" | "UPDATE" | "DELETE";
  payload: Record<string, unknown>;
  branch_scope: string[] | null;
}

/**
 * Apply one change-log row to the local tables.
 *
 * Only the entities a till actually reads are applied. An unknown entity is stored
 * in `change_log` and ignored — not an error, because a newer server may add an
 * entity this build has never heard of, and refusing the page would stall the till
 * forever on a change it cannot use.
 */
function applyChange(sqlite: LocalSqlite, change: ServerChange): void {
  const p = change.payload as Record<string, unknown>;
  const s = (key: string) => (p[key] === undefined || p[key] === null ? null : String(p[key]));
  const n = (key: string, fallback = 0) =>
    p[key] === undefined || p[key] === null ? fallback : Number(p[key]);
  const updatedAt = s("updated_at") ?? new Date().toISOString();

  switch (change.entity) {
    case "models":
      sqlite
        .prepare(
          `INSERT INTO models (id, company_id, code, name_ar, name_en, category_id, sale_price,
             description_ar, description_en, hero_image_key, is_active, deleted_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             name_ar=excluded.name_ar, name_en=excluded.name_en, category_id=excluded.category_id,
             sale_price=excluded.sale_price, description_ar=excluded.description_ar,
             description_en=excluded.description_en, hero_image_key=excluded.hero_image_key,
             is_active=excluded.is_active, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("code") ?? "",
          s("name_ar") ?? "",
          s("name_en") ?? "",
          s("category_id") ?? "",
          n("sale_price"),
          s("description_ar") ?? "",
          s("description_en") ?? "",
          s("hero_image_key"),
          p.is_active === false ? 0 : 1,
          s("deleted_at"),
          updatedAt,
        );
      break;

    case "variants":
      sqlite
        .prepare(
          `INSERT INTO variants (id, company_id, model_id, color_id, size_id, sku, barcode_ean13, is_active, deleted_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             model_id=excluded.model_id, color_id=excluded.color_id, size_id=excluded.size_id,
             sku=excluded.sku, barcode_ean13=excluded.barcode_ean13, is_active=excluded.is_active,
             deleted_at=excluded.deleted_at, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("model_id") ?? "",
          s("color_id") ?? "",
          s("size_id") ?? "",
          s("sku") ?? "",
          s("barcode_ean13"),
          p.is_active === false ? 0 : 1,
          s("deleted_at"),
          updatedAt,
        );
      break;

    case "categories":
      sqlite
        .prepare(
          `INSERT INTO categories (id, company_id, slug, name_ar, name_en, sort_order, is_active, deleted_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name_ar=excluded.name_ar, name_en=excluded.name_en,
             sort_order=excluded.sort_order, is_active=excluded.is_active, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("slug") ?? "",
          s("name_ar") ?? "",
          s("name_en") ?? "",
          n("sort_order"),
          p.is_active === false ? 0 : 1,
          s("deleted_at"),
          updatedAt,
        );
      break;

    case "colors":
      sqlite
        .prepare(
          `INSERT INTO colors (id, company_id, code, name_ar, name_en, hex, sort_order, updated_at)
           VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET code=excluded.code, name_ar=excluded.name_ar, name_en=excluded.name_en,
             hex=excluded.hex, sort_order=excluded.sort_order, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("code") ?? "",
          s("name_ar") ?? "",
          s("name_en") ?? "",
          s("hex") ?? "#000000",
          n("sort_order"),
          updatedAt,
        );
      break;

    case "sizes":
      sqlite
        .prepare(
          `INSERT INTO sizes (id, company_id, code, name_ar, name_en, sort_order, updated_at)
           VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET code=excluded.code, name_ar=excluded.name_ar, name_en=excluded.name_en,
             sort_order=excluded.sort_order, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("code") ?? "",
          s("name_ar") ?? "",
          s("name_en") ?? "",
          n("sort_order"),
          updatedAt,
        );
      break;

    case "customers":
      sqlite
        .prepare(
          `INSERT INTO customers (id, company_id, phone, phone_raw, full_name_ar, full_name_en, notes, pending_push, deleted_at, updated_at)
           VALUES (?,?,?,?,?,?,?,0,?,?)
           ON CONFLICT(id) DO UPDATE SET phone=excluded.phone, phone_raw=excluded.phone_raw,
             full_name_ar=excluded.full_name_ar, full_name_en=excluded.full_name_en,
             notes=excluded.notes, deleted_at=excluded.deleted_at, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("phone") ?? "",
          s("phone_raw"),
          s("full_name_ar") ?? "",
          s("full_name_en") ?? "",
          s("notes"),
          s("deleted_at"),
          updatedAt,
        );
      break;

    case "inventory_movements":
      // Stock arrives as movements, so a sale in another branch can never overwrite
      // this branch's number — the ledger simply grows. Insert-only by design.
      sqlite
        .prepare(
          `INSERT OR IGNORE INTO inventory_movements (id, company_id, warehouse_id, variant_id, qty, reason,
             source_entity, source_id, note, device_id, client_uuid, occurred_at, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("warehouse_id") ?? "",
          s("variant_id") ?? "",
          n("qty"),
          s("reason") ?? "ADJUSTMENT",
          s("source_entity") ?? "sync",
          s("source_id"),
          s("note"),
          s("device_id"),
          s("client_uuid") ?? change.entity_id,
          s("occurred_at") ?? updatedAt,
          s("created_at") ?? updatedAt,
        );
      break;

    case "users":
      sqlite
        .prepare(
          `INSERT INTO users (id, company_id, phone, full_name_ar, full_name_en, pin_hash, is_owner, is_active, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET phone=excluded.phone, full_name_ar=excluded.full_name_ar,
             full_name_en=excluded.full_name_en, pin_hash=excluded.pin_hash, is_owner=excluded.is_owner,
             is_active=excluded.is_active, updated_at=excluded.updated_at`,
        )
        .run(
          change.entity_id,
          s("company_id") ?? "",
          s("phone") ?? "",
          s("full_name_ar") ?? "",
          s("full_name_en") ?? "",
          s("pin_hash") ?? "",
          p.is_owner === true ? 1 : 0,
          p.is_active === false ? 0 : 1,
          updatedAt,
        );
      break;

    default:
      // Unknown entity: recorded below, applied to nothing. See the function doc.
      break;
  }
}

/** Fetch one page past the cursor and apply it atomically. */
export async function pullChanges(
  sqlite: LocalSqlite,
  db: LocalDb,
  http: HttpClient,
  cursor: number,
  limit = 200,
): Promise<PullSummary> {
  const response = await http.get(`/v1/sync/pull?cursor=${cursor}&limit=${limit}`);
  if (response.status < 200 || response.status >= 300) {
    const detail =
      typeof response.body === "object" && response.body && "detail" in response.body
        ? String((response.body as { detail: unknown }).detail)
        : `HTTP ${response.status}`;
    await db.update(deviceState).set({ lastError: detail }).where(eq(deviceState.id, "self"));
    throw new Error(`Pull failed: ${detail}`);
  }

  const body = response.body as {
    changes?: ServerChange[];
    next_cursor?: number;
    has_more?: boolean;
  };
  const changes = body.changes ?? [];
  const nextCursor = body.next_cursor ?? cursor;
  const now = new Date().toISOString();

  const applyPage = sqlite.transaction(() => {
    const record = sqlite.prepare(
      `INSERT INTO change_log (seq, company_id, entity, entity_id, op, payload, branch_scope, applied_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(seq) DO UPDATE SET applied_at = excluded.applied_at`,
    );
    for (const change of changes) {
      applyChange(sqlite, change);
      record.run(
        change.seq,
        String((change.payload as { company_id?: unknown }).company_id ?? ""),
        change.entity,
        change.entity_id,
        change.op,
        JSON.stringify(change.payload),
        change.branch_scope ? JSON.stringify(change.branch_scope) : null,
        now,
      );
    }
    // The cursor moves LAST, in the same transaction as the applied rows: a crash
    // before this point re-delivers the page, never skips it.
    sqlite
      .prepare(
        `UPDATE device_state SET last_seq = ?, last_pull_at = ?, last_error = NULL WHERE id = 'self'`,
      )
      .run(nextCursor, now);
  });
  applyPage();

  return {
    changes: changes.length,
    applied: changes.length,
    nextCursor,
    hasMore: Boolean(body.has_more),
  };
}

/* ─────────────────────────────── status ─────────────────────────────────── */

export async function getSyncStatus(db: LocalDb, online: boolean): Promise<SyncStatus> {
  const state = (await db.select().from(deviceState).where(eq(deviceState.id, "self")).limit(1))[0];
  const counts = await db.select({ status: syncOutbox.status }).from(syncOutbox);
  const pending = counts.filter((c) => c.status === "PENDING").length;
  const failed = counts.filter((c) => c.status === "FAILED").length;
  return {
    online,
    pending,
    failed,
    lastSeq: state?.lastSeq ?? 0,
    lastPullAt: state?.lastPullAt ?? null,
    lastPushAt: state?.lastPushAt ?? null,
    lastError: state?.lastError ?? null,
    deviceId: state?.deviceId ?? null,
    paired: Boolean(state?.deviceToken && state?.deviceId),
  };
}

/**
 * One full cycle: push what is pending, then pull what is new.
 *
 * Pull is repeated while `has_more`, bounded by `maxPages` so a server bug cannot
 * pin the main process in a loop. Push is one batch per cycle — the loop runs every
 * 30 s, so a large backlog drains steadily rather than in one long burst.
 */
export async function runSyncCycle(
  sqlite: LocalSqlite,
  db: LocalDb,
  http: HttpClient,
  options: { deviceId: string; maxPages?: number } = { deviceId: "" },
): Promise<{ push: PushSummary; pull: PullSummary[] }> {
  const state = (await db.select().from(deviceState).where(eq(deviceState.id, "self")).limit(1))[0];
  const deviceId = options.deviceId || state?.deviceId || "";
  const push = deviceId
    ? await pushOutbox(sqlite, db, http, deviceId)
    : { sent: 0, synced: 0, failed: 0, pending: 0, outcomes: [] };

  const pulls: PullSummary[] = [];
  let cursor = state?.lastSeq ?? 0;
  const maxPages = options.maxPages ?? 10;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await pullChanges(sqlite, db, http, cursor);
    pulls.push(result);
    cursor = result.nextCursor;
    if (!result.hasMore || result.changes === 0) break;
  }

  return { push, pull: pulls };
}
