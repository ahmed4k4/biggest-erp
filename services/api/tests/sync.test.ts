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

function attendanceEntry(clientId = randomUUID()) {
  return {
    client_id: clientId,
    device_id: device.id,
    entity: "attendance_events",
    op: "INSERT" as const,
    payload: {
      branch_id: fixtures.branches[0],
      user_id: fixtures.users.CASHIER.id,
      device_id: device.id,
      kind: "IN",
      status: "ON_TIME",
      points: 1,
      happened_at_device: new Date().toISOString(),
      work_date: "2026-12-15",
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

  it("answers NOT_YET_APPLICABLE for a sales entry (Phase 5)", async () => {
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
    const body = (await res.json()) as { results: { status: string; code?: string }[] };
    expect(body.results[0]!.status).toBe("NOT_YET_APPLICABLE");
    expect(body.results[0]!.code).toBe("PHASE_5");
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
    const all = (await (
      await call("GET", "/v1/sync/pull?cursor=0&limit=1000", { token: device.token })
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
      await call("GET", `/v1/sync/pull?cursor=${page1.next_cursor}&limit=1000`, {
        token: device.token,
      })
    ).json()) as { changes: { seq: number }[] };

    expect(page1.changes.length + page2.changes.length).toBe(all.changes.length);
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
    const entries = [
      ...Array.from({ length: 10 }, (_, i) =>
        customerEntry(`+20127700${String(i).padStart(4, "0")}`),
      ),
      ...Array.from({ length: 10 }, () => attendanceEntry()),
    ];

    const push = await call("POST", "/v1/sync/push", { token: device.token, body: { entries } });
    const pushed = (await push.json()) as { results: { status: string }[] };
    expect(pushed.results.filter((r) => r.status === "APPLIED")).toHaveLength(20);

    // Pull from a cursor captured before the push, so this batch is on the wire.
    const start = 0;
    const page1 = (await (
      await call("GET", `/v1/sync/pull?cursor=${start}&limit=10`, { token: device.token })
    ).json()) as { changes: unknown[]; next_cursor: number; has_more: boolean };
    const page2 = (await (
      await call("GET", `/v1/sync/pull?cursor=${page1.next_cursor}&limit=1000`, {
        token: device.token,
      })
    ).json()) as { changes: unknown[]; has_more: boolean };

    expect(page1.changes.length).toBe(10);
    expect(page1.has_more).toBe(true);
    expect(page2.has_more).toBe(false);
    expect(page1.changes.length + page2.changes.length).toBeGreaterThanOrEqual(20);

    // Re-push the same batch: everything is a no-op.
    const again = await call("POST", "/v1/sync/push", { token: device.token, body: { entries } });
    const replayed = (await again.json()) as { results: { status: string }[] };
    expect(replayed.results.filter((r) => r.status === "ALREADY_APPLIED")).toHaveLength(20);
  });
});
