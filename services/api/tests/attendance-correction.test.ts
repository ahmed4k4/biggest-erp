/**
 * Attendance correction (Phase 5 Part 2, D-60).
 *
 * The invariant under test is invariant 10: `attendance_events` is append-only, so
 * a correction is a NEW row that points at the old one and leaves it byte-identical.
 * Several cases therefore count rows rather than inspect a single one — "the
 * original was updated" and "a correction was appended" look the same from a
 * SELECT on the id, and only the count tells them apart.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let deviceId: string;

const sql = () => getSql(TEST_ENV);
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Insert a punch. The kind defaults to OUT, because `trg_attendance_no_double_in`
 * refuses a second IN for the same user and day, and a correction supersedes a
 * punch rather than replacing it — so the fixture must look like a real day that
 * already has its IN.
 */
async function punch(opts: {
  userId: string;
  branchId: string;
  kind?: "IN" | "OUT";
  workDate?: string;
  happenedAt?: string;
  companyId?: string;
  device?: string;
}): Promise<string> {
  const happenedAt = opts.happenedAt ?? new Date().toISOString();
  const rows = await sql()<{ id: string }[]>`
    INSERT INTO attendance_events
      (company_id, branch_id, user_id, device_id, kind, status, points,
       happened_at_device, happened_at_server, work_date, client_uuid)
    VALUES (
      ${opts.companyId ?? fixtures.companyId}::uuid, ${opts.branchId}::uuid,
      ${opts.userId}::uuid, ${opts.device ?? deviceId}::uuid,
      ${opts.kind ?? "OUT"}::attendance_kind, 'ON_TIME', 1,
      ${happenedAt}::timestamptz, ${happenedAt}::timestamptz,
      ${opts.workDate ?? today()}, gen_random_uuid()
    )
    RETURNING id
  `;
  return rows[0]!.id;
}

function correct(id: string, token: string, reason = "punched the wrong device", extra = {}) {
  return call("POST", `/v1/attendance/${id}/correct`, {
    token,
    body: { client_uuid: randomUUID(), reason, ...extra },
  });
}

async function countAll(): Promise<number> {
  const rows = await sql()<{ n: number }[]>`SELECT count(*)::int AS n FROM attendance_events`;
  return rows[0]!.n;
}

async function rowHash(id: string): Promise<string> {
  const rows = await sql()<{ h: string }[]>`
    SELECT md5(row_to_json(e)::text) AS h FROM attendance_events e WHERE e.id = ${id}::uuid
  `;
  return rows[0]!.h;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();

  // `attendance_events.device_id` is NOT NULL and FK to devices, so the fixture
  // needs a real terminal. It is taken from the SAME branch the punches use:
  // a device of another branch would write rows whose `branch_scope` the
  // device-scoped RLS assertion (api_rls block 5) is entitled to treat as foreign.
  const d = await sql()<{ id: string }[]>`
    SELECT id FROM devices
     WHERE company_id = ${fixtures.companyId}::uuid
       AND branch_id = ${fixtures.branches[0]!}::uuid
     ORDER BY created_at LIMIT 1
  `;
  deviceId = d[0]?.id ??
    (
      await sql()<{ id: string }[]>`
        SELECT id FROM devices WHERE company_id = ${fixtures.companyId}::uuid
         ORDER BY created_at LIMIT 1
      `
    )[0]!.id;
});

beforeEach(() => {
  testKV.clear();
});

describe("POST /v1/attendance/:id/correct", () => {
  it("lets a manager correct any event in their branch, appending a NEW row", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const before = await countAll();
    const hashBefore = await rowHash(original);

    const res = await correct(original, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      event: { id: string; correction_of_id: string };
    };
    expect(body.status).toBe("CORRECTED");
    expect(body.event.id).not.toBe(original);
    expect(body.event.correction_of_id).toBe(original);

    // Exactly one row added, and the original is byte-identical.
    expect(await countAll()).toBe(before + 1);
    expect(await rowHash(original)).toBe(hashBefore);
  });

  it("leaves the original row untouched — UPDATE path is impossible", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const before = await sql()<{ u: string | null }[]>`
      SELECT correction_of_id::text AS u FROM attendance_events WHERE id = ${original}::uuid
    `;

    await correct(original, await tokenFor("BRANCH_MANAGER"));

    const after = await sql()<{ u: string | null; n: number }[]>`
      SELECT correction_of_id::text AS u,
             (SELECT count(*)::int FROM attendance_events WHERE correction_of_id = ${original}::uuid) AS n
        FROM attendance_events WHERE id = ${original}::uuid
    `;
    // The original still points at nobody; the correction points at it.
    expect(before[0]!.u).toBeNull();
    expect(after[0]!.u).toBeNull();
    expect(after[0]!.n).toBe(1);
  });

  it("lets a cashier correct their own event today", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const res = await correct(original, await tokenFor("CASHIER"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("CORRECTED");
  });

  it("refuses a cashier correcting another user's event", async () => {
    const original = await punch({
      userId: fixtures.users.WAREHOUSE_KEEPER.id,
      branchId: fixtures.branches[0]!,
    });
    const before = await countAll();

    const res = await correct(original, await tokenFor("CASHIER"));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("CORRECTION_FORBIDDEN");
    expect(await countAll()).toBe(before);
  });

  it("refuses a cashier correcting their own event from an earlier day", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
      workDate: "2020-01-01",
      happenedAt: "2020-01-01T09:00:00Z",
    });
    const res = await correct(original, await tokenFor("CASHIER"));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("CORRECTION_FORBIDDEN");
  });

  it("lets a manager correct an event from an earlier day", async () => {
    // The manager rule is not time-limited: catching last week's error is the job.
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
      workDate: "2020-01-01",
      happenedAt: "2020-01-01T09:00:00Z",
    });
    const res = await correct(original, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(200);
  });

  it("rejects a reason shorter than 10 characters", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const before = await countAll();

    const res = await correct(original, await tokenFor("BRANCH_MANAGER"), "short");
    expect(res.status).toBe(400);
    // Rejected by the schema, so nothing reached the database.
    expect(await countAll()).toBe(before);
  });

  it("is idempotent: the same client_uuid returns the row it already wrote", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const clientUuid = randomUUID();
    const token = await tokenFor("BRANCH_MANAGER");
    const body = { client_uuid: clientUuid, reason: "wrong device, retried after timeout" };

    const first = await call("POST", `/v1/attendance/${original}/correct`, { token, body });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { status: string; event: { id: string } };

    const before = await countAll();
    const second = await call("POST", `/v1/attendance/${original}/correct`, { token, body });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { status: string; event: { id: string } };

    expect(secondBody.status).toBe("ALREADY_APPLIED");
    expect(secondBody.event.id).toBe(firstBody.event.id);
    expect(await countAll()).toBe(before);
  });

  it("refuses a correction of an event in another company", async () => {
    // ACME's own branch, but a DEVICE from the biggest company is not valid for it,
    // so this event belongs to the other tenant only by `company_id`; that is what
    // the scope check compares. The kind is OUT so it cannot collide with any other
    // punch in this file (`trg_attendance_no_double_in` is per user and day).
    const foreign = await sql()<{ id: string }[]>`
      INSERT INTO attendance_events
        (company_id, branch_id, user_id, device_id, kind, status, points,
         happened_at_device, happened_at_server, work_date, client_uuid)
      SELECT ${fixtures.otherCompanyId}::uuid, ${fixtures.otherBranchId}::uuid,
             u.id, d.id,
             'OUT'::attendance_kind, 'ON_TIME', 1, now(), now(), ${today()}, gen_random_uuid()
        FROM users u, devices d
       WHERE u.company_id = ${fixtures.companyId}::uuid
         AND d.company_id = ${fixtures.companyId}::uuid
         AND u.id = ${fixtures.users.ACCOUNTANT.id}::uuid
       LIMIT 1
      RETURNING id
    `;

    const res = await correct(foreign[0]!.id, await tokenFor("BRANCH_MANAGER"));
    // Not found in this tenant -> SCOPE_VIOLATION. Either the 403 from the service
    // or the 400 from the function's raise is acceptable; the code is the contract.
    expect([400, 403]).toContain(res.status);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("refuses a correction against a branch outside the manager's scope", async () => {
    const otherBranchPunch = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[1]!,
    });
    const res = await correct(otherBranchPunch, await tokenFor("BRANCH_MANAGER"));
    // The service refuses before the function is reached, so this is a 403 with the
    // same code the function would have raised.
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("records the corrector and the reason on the new row", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const res = await correct(
      original,
      await tokenFor("BRANCH_MANAGER"),
      "clock was 40 minutes fast",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { event: { id: string } };

    const rows = await sql()<{ approved_by: string | null; correction_reason: string | null }[]>`
      SELECT approved_by::text, correction_reason
        FROM attendance_events WHERE id = ${body.event.id}::uuid
    `;
    expect(rows[0]!.approved_by).toBe(fixtures.users.BRANCH_MANAGER.id);
    expect(rows[0]!.correction_reason).toBe("clock was 40 minutes fast");
  });

  it("requires X-Idempotency-Key", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
    });
    const res = await call("POST", `/v1/attendance/${original}/correct`, {
      token: await tokenFor("BRANCH_MANAGER"),
      idempotencyKey: null,
      body: { client_uuid: randomUUID(), reason: "missing idempotency key here" },
    });
    expect(res.status).toBe(400);
  });

  it("applies a corrected happened_at when one is supplied", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
      happenedAt: new Date().toISOString(),
    });
    const corrected = "2026-06-01T07:30:00.000Z";

    const res = await correct(
      original,
      await tokenFor("BRANCH_MANAGER"),
      "time was entered wrong",
      {
        happened_at: corrected,
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { event: { happened_at_device: string } };
    expect(new Date(body.event.happened_at_device).toISOString()).toBe(corrected);
  });

  it("carries the original's kind and user onto the correction (Phase-3 guard)", async () => {
    const original = await punch({
      userId: fixtures.users.CASHIER.id,
      branchId: fixtures.branches[0]!,
      kind: "OUT",
    });
    const res = await correct(original, await tokenFor("BRANCH_MANAGER"), "device clock drifted");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { event: { id: string; kind: string; user_id: string } };

    expect(body.event.kind).toBe("OUT");
    expect(body.event.user_id).toBe(fixtures.users.CASHIER.id);
  });
});
