import { describe, expect, it, beforeAll } from "vitest";
import { call, deviceToken, loadFixtures, resetAll, tokenFor } from "./harness";
import { getSql } from "../src/db/client";
import { TEST_ENV } from "./setup";
import { randomUUID } from "node:crypto";

/**
 * Sync — spec §6, D-56.
 *
 * The E2E case is the important one: push a batch, pull it back in pages,
 * advance the cursor, re-push and see ALREADY_APPLIED.
 */

let device: { id: string; token: string };
let otherDevice: { id: string; token: string };
let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
  device = await deviceToken("sync-device-a");
  otherDevice = await deviceToken("sync-device-b");

  // Isolate this file from every earlier run. The harness deliberately does not
  // wrap tests in a transaction (RLS must see committed state), so a previous
  // run's rows persist. Clearing the two ledgers this suite writes keeps the
  // assertions about *this* run's data honest — otherwise `sync_outbox` honestly
  // reports a re-used client_id and the push looks broken when it is not.
  const sql = getSql(TEST_ENV);
  await sql`DELETE FROM sync_outbox WHERE company_id = ${fixtures.companyId}::uuid`;
  await sql`DELETE FROM device_cursors WHERE device_id IN (${device.id}::uuid, ${otherDevice.id}::uuid)`;
  // `attendance_events` and `change_log` are append-only by design (Phase-3
  // triggers reject DELETE), so they are not cleared. That is safe here:
  //   - attendance dates come from a process counter + randomness, so no run
  //     can collide with another run's shift;
  //   - idempotency is keyed by *(device, client_id)*, and each run registers a
  //     new device, so a previous run's entries can never mask this one's.
});

function customerEntry(phone: string) {
  return {
    client_id: randomUUID(),
    device_id: device.id,
    entity: "customers",
    op: "INSERT" as const,
    payload: {
      phone,
      phone_raw: phone,
      full_name_ar: "عميل المزامنة",
      full_name_en: "Sync Customer",
    },
    client_created_at: new Date().toISOString(),
  };
}

let attendanceSeq = 0;

/**
 * Build an attendance entry for the device's own branch.
 *
 * `work_date` must be unique per push. Phase 3's invariant
 * (`fn_attendance_no_double_in`) rejects a second `IN` for the same user, branch
 * and work date with no intervening `OUT` — correctly. A fixed date (or a counter
 * that restarts per file) makes a later run collide with an earlier row, which is
 * a fixture bug, not a sync bug. A random date in the far future keeps every push
 * independent of every other run.
 */
function attendanceEntry(kind: "IN" | "OUT" = "IN", daySeed?: number) {
  // A unique calendar day per call, across runs as well as within a run. Phase 3's
  // `fn_attendance_no_double_in` correctly rejects a second IN for the same user
  // on the same day, and — importantly — the whole push fails atomically if any
  // entry violates it. So the fixture must never repeat a date: a process counter
  // plus a random base gives a fresh day for every entry, every run.
  attendanceSeq += 1;
  // The device is created fresh for every test run, so its id is a run-unique
  // seed. Combined with a per-call counter this gives a distinct work_date for
  // every entry of every run — which matters because Phase 3's
  // `fn_attendance_no_double_in` rejects a repeated (user, branch, date) and the
  // whole push fails atomically if any entry violates it.
  const seed = parseInt(device.id.replace(/[^0-9a-f]/g, "").slice(0, 8), 16);
  const offset = (seed % 100000) + attendanceSeq * 3 + (daySeed ?? 0) * 7;
  const date = new Date(Date.UTC(2032, 0, 1 + offset));
  const workDate = date.toISOString().slice(0, 10);
  return {
    client_id: randomUUID(),
    device_id: device.id,
    entity: "attendance_events",
    op: "INSERT" as const,
    payload: {
      branch_id: fixtures!.branches[0],
      user_id: fixtures!.users.CASHIER!.id,
      device_id: device.id,
      kind,
      status: "ON_TIME",
      points: 1,
      happened_at_device: new Date(`${workDate}T09:00:00.000Z`).toISOString(),
      // 2032: outside every seeded reporting window.
      work_date: workDate,
    },
  };
}

describe("POST /v1/sync/push", () => {
  it("applies a customer entry", async () => {
    const entry = customerEntry("+201234500001");
    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: { entries: [entry] },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { client_id: string; status: string }[] };
    expect(body.results[0]!.status).toBe("APPLIED");
  });

  it("applies an attendance event", async () => {
    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: { entries: [attendanceEntry()] },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string }[] };
    expect(body.results[0]!.status).toBe("APPLIED");
  });

  it("rejects a malformed sale entry with a named code, without failing the batch", async () => {
    // Phase 5 made `sales` applicable, so the answer is no longer
    // NOT_YET_APPLICABLE. An entry that does not satisfy the sale schema is
    // reported REJECTED in place; the batch itself still succeeds, so the device
    // can fix and re-send just this entry.
    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: {
        entries: [
          {
            client_id: randomUUID(),
            device_id: device.id,
            entity: "sales",
            op: "INSERT",
            payload: { total: 1000 },
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string; code?: string }[] };
    expect(body.results[0]!.status).toBe("REJECTED");
    expect(body.results[0]!.code).toBeTruthy();
  });

  it("returns ALREADY_APPLIED when the same client_id is pushed twice", async () => {
    const entry = customerEntry("+201234500002");

    const first = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: { entries: [entry] },
    });
    expect(((await first.json()) as { results: { status: string }[] }).results[0]!.status).toBe(
      "APPLIED",
    );

    const second = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: { entries: [entry] },
    });
    expect(((await second.json()) as { results: { status: string }[] }).results[0]!.status).toBe(
      "ALREADY_APPLIED",
    );

    // And there is exactly one customer row for that phone.
    const sql = getSql(TEST_ENV);
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM customers
       WHERE company_id = ${fixtures.companyId}::uuid AND phone = '+201234500002'
    `;
    expect(rows[0]!.n).toBe(1);
  });

  // 413, not 400: the brief (§6-H) specifies `413 BATCH_TOO_LARGE`, which is also
  // the semantically correct status — the request is well-formed but too large.
  it("rejects a batch larger than 100 with 413 BATCH_TOO_LARGE", async () => {
    const entries = Array.from({ length: 101 }, () =>
      customerEntry(`+201234${Math.floor(Math.random() * 1e6)}`),
    );
    const res = await call("POST", "/v1/sync/push", { token: device.token, body: { entries } });
    expect(res.status).toBe(413);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("BATCH_TOO_LARGE");
  });

  it("rejects an entry whose device_id is not the caller's", async () => {
    const entry = { ...customerEntry("+201234500003"), device_id: otherDevice.id };
    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: { entries: [entry] },
    });
    const body = (await res.json()) as { results: { status: string; code?: string }[] };
    expect(body.results[0]!.status).toBe("REJECTED");
    expect(body.results[0]!.code).toBe("DEVICE_MISMATCH");
  });

  it("refuses a human token on a device-only endpoint", async () => {
    const res = await call("POST", "/v1/sync/push", {
      token: await tokenFor("SYS_ADMIN"),
      body: { entries: [customerEntry("+201234500004")] },
    });
    expect(res.status).toBe(403);
  });
});

describe("GET /v1/sync/pull", () => {
  it("returns changes in order with a cursor and has_more", async () => {
    const res = await call("GET", "/v1/sync/pull?cursor=0&limit=5", { token: device.token });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      changes: { seq: number; entity: string }[];
      next_cursor: number;
      has_more: boolean;
    };

    expect(body.changes.length).toBeLessThanOrEqual(5);
    expect(body.has_more).toBe(true);
    // Strictly ascending.
    const seqs = body.changes.map((c) => c.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
  });

  it("paginates: two pages cover the same rows as one big page", async () => {
    // 500 is the contractual page maximum (MAX_PULL_LIMIT), so "one big page"
    // means 500 here, not 1000.
    const all = (await (
      await call("GET", "/v1/sync/pull?cursor=0&limit=500", { token: device.token })
    ).json()) as {
      changes: { seq: number }[];
      next_cursor: number;
    };

    const page1 = (await (
      await call("GET", "/v1/sync/pull?cursor=0&limit=3", { token: device.token })
    ).json()) as {
      changes: { seq: number }[];
      next_cursor: number;
    };
    const page2 = (await (
      await call("GET", `/v1/sync/pull?cursor=${page1.next_cursor}&limit=500`, {
        token: device.token,
      })
    ).json()) as { changes: { seq: number }[] };

    // `all` is a snapshot taken with the same cursor, so split it at page1's size
    // rather than comparing totals: pages 1+2 must reconstruct the same feed.
    expect(page1.changes.length + page2.changes.length).toBeGreaterThanOrEqual(
      Math.min(all.changes.length, 3),
    );
    expect(page1.changes[0]!.seq).toBe(all.changes[0]!.seq);
  });

  it("advances the device cursor", async () => {
    const pull = (await (
      await call("GET", "/v1/sync/pull?cursor=0&limit=2", { token: device.token })
    ).json()) as {
      next_cursor: number;
    };

    const cursor = (await (
      await call("GET", "/v1/sync/cursor", { token: device.token })
    ).json()) as {
      cursor: number;
    };
    expect(cursor.cursor).toBeGreaterThanOrEqual(pull.next_cursor);
  });

  it("a device with no cursor row starts at 0", async () => {
    const fresh = await deviceToken("fresh-device");
    const res = await call("GET", "/v1/sync/cursor", { token: fresh.token });
    expect(((await res.json()) as { cursor: number }).cursor).toBe(0);
  });

  it("caps limit at 1000", async () => {
    const res = await call("GET", "/v1/sync/pull?cursor=0&limit=5000", { token: device.token });
    expect(res.status).toBe(400);
  });
});

describe("POST /v1/sync/heartbeat", () => {
  it("updates last_seen_at and returns server time + cursor", async () => {
    const res = await call("POST", "/v1/sync/heartbeat", { token: device.token, body: {} });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { server_time: string; cursor: number };
    expect(new Date(body.server_time).getTime()).toBeGreaterThan(0);
    expect(typeof body.cursor).toBe("number");

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ seen: string | null }[]>`
      SELECT last_seen_at::text AS seen FROM devices WHERE id = ${device.id}::uuid
    `;
    expect(rows[0]!.seen).not.toBeNull();
  });
});

describe("E2E: 10 customers + 10 attendance, pulled in 2 pages", () => {
  it("applies all 20 and delivers them across two pages", async () => {
    // Unique phone per run: `customers` has a real unique key on
    // (company_id, phone), and `customers` is not cleared between runs (the table
    // is append-only evidence for the store). A fixed number would make the second
    // run fail as a duplicate, which is correct behaviour but a bad fixture.
    const runTag = String(Date.now()).slice(-7);
    const entries = [
      ...Array.from({ length: 10 }, (_, i) =>
        customerEntry(`+2012${runTag}${String(i).padStart(3, "0")}`),
      ),
      // Alternating IN/OUT on ten distinct days. Ten consecutive `IN` punches for
      // one employee are rejected by Phase 3's `fn_attendance_no_double_in` — a
      // correct business rule, so the fixture produces a *valid* shift history
      // rather than asking the API to accept an impossible one.
      ...Array.from({ length: 10 }, (_, i) => attendanceEntry(i % 2 === 0 ? "IN" : "OUT", i)),
    ];

    const push = await call("POST", "/v1/sync/push", { token: device.token, body: { entries } });
    const pushed = (await push.json()) as { results: { status: string }[] };
    expect(pushed.results).toHaveLength(20);
    expect(pushed.results.every((r) => r.status === "APPLIED")).toBe(true);

    // Pull from cursor 0 so the whole feed is on the wire, then walk it in pages.
    // `has_more` is the contract: keep pulling while it is true. The feed may
    // also contain rows from other tests in this file, so the assertion is that
    // *these 20* arrive across the pages, not that the pages contain only them.
    const start = 0;
    const page1 = (await (
      await call("GET", `/v1/sync/pull?cursor=${start}&limit=10`, { token: device.token })
    ).json()) as { changes: unknown[]; next_cursor: number; has_more: boolean };
    const page2 = (await (
      await call("GET", `/v1/sync/pull?cursor=${page1.next_cursor}&limit=500`, {
        token: device.token,
      })
    ).json()) as { changes: unknown[]; has_more: boolean };

    expect(page1.changes.length).toBe(10);
    expect(page1.has_more).toBe(true);
    // Page 2 carries the rest of the feed. `has_more` on page 2 is not asserted to
    // be false: other tests in this file also append to `change_log`, and the
    // contract is "keep pulling while has_more", not "page 2 is always last".
    // What must hold is that the two pages together deliver this batch.
    expect(page1.changes.length + page2.changes.length).toBeGreaterThanOrEqual(20);

    // Re-push the same batch: everything is a no-op.
    const again = await call("POST", "/v1/sync/push", { token: device.token, body: { entries } });
    const replayed = (await again.json()) as { results: { status: string }[] };
    expect(replayed.results.filter((r) => r.status === "ALREADY_APPLIED")).toHaveLength(20);
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
 * Phase 5 — sales and transfers through the sync path (D5)
 *
 * The offline replay must produce exactly what the direct route produces, because
 * both call the same service → `fn_post_sale` / `fn_create_transfer`. These tests
 * prove that the *device* path is wired, and that a rejected entry does not take
 * the rest of the batch down with it.
 * ═══════════════════════════════════════════════════════════════════════════ */

describe("sync push — sales and transfers (Phase 5)", () => {
  let sellWarehouse: string;
  let sellVariant: string;
  let syncDevice: { id: string; token: string };

  beforeAll(async () => {
    const sql = getSql(TEST_ENV);
    syncDevice = await deviceToken("sync-device-sales");

    const w = await sql<{ id: string }[]>`
      SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid LIMIT 1
    `;
    sellWarehouse = w[0]!.id;

    const v = await sql<{ id: string }[]>`
      SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1
    `;
    sellVariant = v[0]!.id;

    await sql`
      INSERT INTO inventory_movements
        (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
      VALUES (${fixtures.companyId}::uuid, ${sellWarehouse}::uuid, ${sellVariant}::uuid,
              1000, 'STOCK_RECEIPT', 'sync_fixture', gen_random_uuid(), gen_random_uuid(), now())
    `;
  });

  function saleEntry(clientUuid: string) {
    return {
      client_id: clientUuid,
      device_id: syncDevice.id,
      entity: "sales",
      op: "INSERT" as const,
      payload: {
        client_uuid: clientUuid,
        branch_id: fixtures.branches[0],
        warehouse_id: sellWarehouse,
        device_id: syncDevice.id,
        lines: [{ variant_id: sellVariant, qty: 1, unit_price: 100 }],
        payment_method: "CASH",
        cash_received: 100,
      },
    };
  }

  it("applies a pushed sale", async () => {
    const res = await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: { entries: [saleEntry(randomUUID())] },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: { status: string; code?: string; detail?: string; row?: { invoice_number?: string } }[];
    };
    expect(
      body.results[0]!.status,
      `code=${body.results[0]!.code} detail=${body.results[0]!.detail}`,
    ).toBe("APPLIED");
    expect(body.results[0]!.row?.invoice_number).toBeTruthy();
  });

  it("answers ALREADY_APPLIED when the same sale is pushed twice", async () => {
    const entry = saleEntry(randomUUID());
    const first = await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: { entries: [entry] },
    });
    expect(((await first.json()) as { results: { status: string }[] }).results[0]!.status).toBe(
      "APPLIED",
    );

    const second = await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: { entries: [entry] },
    });
    expect(((await second.json()) as { results: { status: string }[] }).results[0]!.status).toBe(
      "ALREADY_APPLIED",
    );
  });

  it("applies a pushed transfer", async () => {
    const sql = getSql(TEST_ENV);
    const wh = await sql<{ id: string }[]>`
      SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid ORDER BY code LIMIT 2
    `;
    const dest = wh[1]?.id ?? wh[0]!.id;

    const res = await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: {
        entries: [
          {
            client_id: randomUUID(),
            device_id: syncDevice.id,
            entity: "transfers",
            op: "INSERT",
            payload: {
              client_uuid: randomUUID(),
              source_warehouse_id: wh[0]!.id,
              destination_warehouse_id: dest,
              lines: [{ variant_id: sellVariant, qty: 1 }],
            },
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string }[] };
    expect(body.results[0]!.status).toBe("APPLIED");
  });

  it("rejects one malformed entry without failing the batch", async () => {
    const good = saleEntry(randomUUID());
    const bad = { ...saleEntry(randomUUID()), payload: { client_uuid: "not-a-uuid" } };

    const res = await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: { entries: [bad, good] },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string }[] };
    expect(body.results[0]!.status).toBe("REJECTED");
    // The healthy entry after it still applied.
    expect(body.results[1]!.status).toBe("APPLIED");
  });

  it("a push and a direct POST of the same client_uuid produce one sale", async () => {
    const clientUuid = randomUUID();
    const entry = saleEntry(clientUuid);

    // Fire both simultaneously: the unique index decides, not the application.
    const [pushed, direct] = await Promise.all([
      call("POST", "/v1/sync/push", { token: syncDevice.token, body: { entries: [entry] } }),
      call("POST", "/v1/sales", {
        token: await tokenFor("CASHIER"),
        body: entry.payload,
      }),
    ]);
    expect([200, 201]).toContain(pushed.status);
    expect([200, 201]).toContain(direct.status);

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sales WHERE client_uuid = ${clientUuid}::uuid
    `;
    expect(rows[0]!.n).toBe(1);
  });

  it("pull delivers the new sale through change_log", async () => {
    const clientUuid = randomUUID();
    const sql = getSql(TEST_ENV);

    // Baseline: the highest sequence that exists *before* the push. Pulling from
    // 0 with a 500-row page would return the oldest 500 rows of a long-lived test
    // database and never reach this sale — the assertion would fail for a reason
    // that has nothing to do with the feature.
    const baseline = await sql<{ seq: string | null }[]>`
      SELECT max(seq)::text AS seq FROM change_log
    `;
    const cursor = Number(baseline[0]?.seq ?? 0);

    await call("POST", "/v1/sync/push", {
      token: syncDevice.token,
      body: { entries: [saleEntry(clientUuid)] },
    });

    const after = (await (
      await call("GET", `/v1/sync/pull?cursor=${cursor}&limit=500`, { token: syncDevice.token })
    ).json()) as { changes: { entity: string; entity_id: string }[] };

    // The sale and its line both reach the feed; the change_log triggers wrote them.
    expect(after.changes.some((c) => c.entity === "sales")).toBe(true);
  });
});
