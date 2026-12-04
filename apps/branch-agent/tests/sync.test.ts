import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IDS, makeTestDb, seedBranch, type TestDb } from "./fixtures";
import { createLocalSale } from "../src/main/sales";
import {
  pushOutbox,
  pullChanges,
  runSyncCycle,
  getSyncStatus,
  type HttpClient,
} from "../src/sync/engine";

/**
 * The sync protocol against a scripted server.
 *
 * The fake implements the *contract*, not the implementation: it returns per-entry
 * verdicts exactly as `POST /v1/sync/push` does, and pages of `change_log` rows as
 * `GET /v1/sync/pull` does. Every failure branch that matters is reachable this way,
 * which a live server cannot offer on demand.
 */
let t: TestDb;

beforeAll(async () => {
  t = makeTestDb();
  await seedBranch(t);
});

afterAll(() => t.cleanup());

interface FakeOptions {
  push?: { status: number; body: unknown } | "throw";
  /** A page for a cursor, or `"throw"` to simulate a dropped connection. */
  pull?: (cursor: number) => { status: number; body: unknown } | "throw";
  /** A single page returned regardless of cursor. */
  pullPage?: { status: number; body: unknown };
  pullThrows?: boolean;
}

function fakeHttp(options: FakeOptions, calls: string[] = []): HttpClient {
  return {
    async get(path) {
      calls.push(`GET ${path}`);
      if (path === "/health") return { status: 200, body: { status: "ok" } };
      const cursor = Number(new URL(`http://x${path}`).searchParams.get("cursor") ?? 0);
      if (options.pullThrows) throw new Error("network down");
      if (options.pullPage) return options.pullPage;
      const res = options.pull?.(cursor) ?? {
        status: 200,
        body: { changes: [], next_cursor: cursor, has_more: false },
      };
      if (res === "throw") throw new Error("network down");
      return res;
    },
    async post(path, body) {
      calls.push(`POST ${path}`);
      void body;
      if (options.push === "throw") throw new Error("network down");
      return options.push ?? { status: 200, body: { results: [] } };
    },
  };
}

function pendingSale(): string {
  const sale = createLocalSale(t.sqlite, t.db, {
    companyId: IDS.company,
    branchId: IDS.branch,
    warehouseId: IDS.warehouse,
    deviceId: IDS.device,
    deviceLabel: "TILL-1",
    branchCode: "ALX",
    cashierId: IDS.cashier,
    paymentMethod: "CASH",
    lines: [{ variantId: IDS.variantM, qty: 1, unitPrice: 45000 }],
  });
  return sale.clientUuid;
}

const outboxStatus = (clientId: string) =>
  t.sqlite
    .prepare(`SELECT status, attempts, last_error FROM sync_outbox WHERE client_id = ?`)
    .get(clientId) as {
    status: string;
    attempts: number;
    last_error: string | null;
  };

describe("push (outbox → server)", () => {
  it("marks an APPLIED entry SYNCED", async () => {
    const clientId = pendingSale();
    const summary = await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({
        push: { status: 200, body: { results: [{ client_id: clientId, status: "APPLIED" }] } },
      }),
      IDS.device,
    );
    expect(summary.synced).toBe(1);
    expect(outboxStatus(clientId).status).toBe("SYNCED");
  });

  it("treats ALREADY_APPLIED as success (a retried push)", async () => {
    const clientId = pendingSale();
    await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({
        push: {
          status: 200,
          body: { results: [{ client_id: clientId, status: "ALREADY_APPLIED" }] },
        },
      }),
      IDS.device,
    );
    expect(outboxStatus(clientId).status).toBe("SYNCED");
  });

  it("marks a REJECTED entry FAILED with the server's code, and does not retry forever", async () => {
    const clientId = pendingSale();
    const summary = await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({
        push: {
          status: 200,
          body: {
            results: [{ client_id: clientId, status: "REJECTED", code: "INSUFFICIENT_STOCK" }],
          },
        },
      }),
      IDS.device,
    );
    expect(summary.failed).toBe(1);
    const row = outboxStatus(clientId);
    expect(row.status).toBe("FAILED");
    expect(row.last_error).toBe("INSUFFICIENT_STOCK");

    // A second push must not pick it up again.
    const again = await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({ push: { status: 200, body: { results: [] } } }),
      IDS.device,
    );
    expect(again.sent).toBe(0);
  });

  it("leaves a NOT_YET_APPLICABLE entry pending and counts the attempt", async () => {
    const clientId = pendingSale();
    await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({
        push: {
          status: 200,
          body: {
            results: [{ client_id: clientId, status: "NOT_YET_APPLICABLE", code: "PHASE_5" }],
          },
        },
      }),
      IDS.device,
    );
    const row = outboxStatus(clientId);
    expect(row.status).toBe("PENDING");
    expect(row.attempts).toBeGreaterThanOrEqual(1);
  });

  it("keeps every entry pending when the network fails", async () => {
    const clientId = pendingSale();
    const summary = await pushOutbox(t.sqlite, t.db, fakeHttp({ push: "throw" }), IDS.device);
    expect(summary.synced).toBe(0);
    const row = outboxStatus(clientId);
    expect(row.status).toBe("PENDING");
    expect(row.attempts).toBeGreaterThanOrEqual(1);
    expect(row.last_error).toMatch(/network/i);
  });

  it("keeps entries pending on a 429 instead of losing them", async () => {
    const clientId = pendingSale();
    await pushOutbox(
      t.sqlite,
      t.db,
      fakeHttp({ push: { status: 429, body: { code: "RATE_LIMITED", detail: "Slow down." } } }),
      IDS.device,
    );
    const row = outboxStatus(clientId);
    expect(row.status).toBe("PENDING");
    expect(row.last_error).toBe("Slow down.");
  });
});

describe("pull (change log → local tables)", () => {
  it("applies a model change and advances the cursor", async () => {
    const http = fakeHttp({
      pull: (cursor) =>
        cursor === 0
          ? {
              status: 200,
              body: {
                changes: [
                  {
                    seq: 7,
                    entity: "models",
                    entity_id: IDS.model2,
                    op: "UPDATE",
                    payload: {
                      company_id: IDS.company,
                      name_en: "Plain Tee (v2)",
                      sale_price: 21000,
                      updated_at: "2026-12-04T11:00:00Z",
                    },
                    branch_scope: null,
                  },
                ],
                next_cursor: 7,
                has_more: false,
              },
            }
          : { status: 200, body: { changes: [], next_cursor: cursor, has_more: false } },
    });

    const result = await pullChanges(t.sqlite, t.db, http, 0);
    expect(result.changes).toBe(1);
    expect(result.nextCursor).toBe(7);

    const model = t.sqlite
      .prepare(`SELECT name_en, sale_price FROM models WHERE id = ?`)
      .get(IDS.model2) as {
      name_en: string;
      sale_price: number;
    };
    expect(model.name_en).toBe("Plain Tee (v2)");
    expect(model.sale_price).toBe(21000);

    const state = t.sqlite.prepare(`SELECT last_seq FROM device_state WHERE id = 'self'`).get() as {
      last_seq: number;
    };
    expect(state.last_seq).toBe(7);
  });

  it("applies incoming stock as a new ledger movement", async () => {
    const http = fakeHttp({
      pull: () => ({
        status: 200,
        body: {
          changes: [
            {
              seq: 9,
              entity: "inventory_movements",
              entity_id: "incoming-1",
              op: "INSERT",
              payload: {
                company_id: IDS.company,
                warehouse_id: IDS.warehouse,
                variant_id: IDS.variantM,
                qty: 5,
                reason: "STOCK_RECEIPT",
                source_entity: "stock_receipts",
                client_uuid: "incoming-1",
                occurred_at: "2026-12-04T11:00:00Z",
              },
              branch_scope: [IDS.branch],
            },
          ],
          next_cursor: 9,
          has_more: false,
        },
      }),
    });
    const before = (
      t.sqlite
        .prepare(`SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE variant_id = ?`)
        .get(IDS.variantM) as { n: number }
    ).n;
    await pullChanges(t.sqlite, t.db, http, 7);
    const after = (
      t.sqlite
        .prepare(`SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE variant_id = ?`)
        .get(IDS.variantM) as { n: number }
    ).n;
    expect(after).toBe(before + 5);
  });

  it("re-delivering the same seq does not double-apply", async () => {
    const page = {
      status: 200 as const,
      body: {
        changes: [
          {
            seq: 11,
            entity: "inventory_movements",
            entity_id: "incoming-2",
            op: "INSERT",
            payload: {
              company_id: IDS.company,
              warehouse_id: IDS.warehouse,
              variant_id: IDS.variantL,
              qty: 4,
              reason: "STOCK_RECEIPT",
              client_uuid: "incoming-2",
              occurred_at: "2026-12-04T11:05:00Z",
            },
            branch_scope: null,
          },
        ],
        next_cursor: 11,
        has_more: false,
      },
    };
    const http = fakeHttp({ pullPage: page });
    await pullChanges(t.sqlite, t.db, http, 9);
    const once = (
      t.sqlite
        .prepare(`SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE variant_id = ?`)
        .get(IDS.variantL) as { n: number }
    ).n;
    // Same page again (a dropped acknowledgement): the cursor is idempotent.
    await pullChanges(t.sqlite, t.db, http, 9);
    const twice = (
      t.sqlite
        .prepare(`SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE variant_id = ?`)
        .get(IDS.variantL) as { n: number }
    ).n;
    expect(twice).toBe(once);
  });

  it("keeps the cursor when a pull fails, so nothing is skipped", async () => {
    const before = (
      t.sqlite.prepare(`SELECT last_seq FROM device_state WHERE id='self'`).get() as {
        last_seq: number;
      }
    ).last_seq;
    await expect(
      pullChanges(t.sqlite, t.db, fakeHttp({ pullThrows: true }), before),
    ).rejects.toThrow();
    const after = (
      t.sqlite.prepare(`SELECT last_seq FROM device_state WHERE id='self'`).get() as {
        last_seq: number;
      }
    ).last_seq;
    expect(after).toBe(before);
  });
});

describe("full cycle", () => {
  it("pushes, pulls and reports a status the UI can show", async () => {
    const clientId = pendingSale();
    const http = fakeHttp({
      push: { status: 200, body: { results: [{ client_id: clientId, status: "APPLIED" }] } },
      pull: (cursor) => ({
        status: 200,
        body: { changes: [], next_cursor: cursor, has_more: false },
      }),
    });

    const result = await runSyncCycle(t.sqlite, t.db, http, { deviceId: IDS.device });
    expect(result.push.synced).toBe(1);

    const status = await getSyncStatus(t.db, true);
    expect(status.paired).toBe(true);
    expect(status.online).toBe(true);
  });
});
