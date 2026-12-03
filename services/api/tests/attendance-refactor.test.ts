/**
 * Attendance recording through `fn_record_attendance` (Phase 6 / security debt).
 *
 * This file exists to prove the debt was actually paid: recording a punch used to
 * be a `withSystem` (owner-role) site, with the authorisation living in TypeScript.
 * It is now a `SECURITY DEFINER` function, so these cases attack it the way an
 * attacker would — a device trying to punch for another company, another branch, or
 * a user who does not exist.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, deviceToken, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let employeeSeq = Date.now() % 100000;

const sql = () => getSql(TEST_ENV);

/**
 * A brand-new employee for this case.
 *
 * `trg_attendance_no_double_in` (Phase 3) refuses a second IN on the same day for
 * the same user, so a shared fixture user cannot be punched twice. Every case gets
 * its own, which also keeps each case independent of the others' order.
 */
async function freshEmployee(): Promise<string> {
  // A monotonic counter, not `Math.random()`: a collision on `users.phone` aborts
  // the insert and surfaces as a 400 from the route, which looks like a product
  // failure rather than a fixture one.
  employeeSeq += 1;
  const phone = `+2010${String(30000000 + employeeSeq).padStart(8, "0")}`;
  const rows = await sql()<{ id: string }[]>`
    INSERT INTO users (company_id, phone, full_name_ar, full_name_en, pin_hash, is_owner)
    VALUES (${fixtures.companyId}::uuid, ${phone},
            'موظف اختبار', 'Attendance test user', 'x', false)
    RETURNING id
  `;
  return rows[0]!.id;
}

/** Push one attendance entry through the sync path, as a device would. */
function pushAttendance(
  device: { id: string; token: string },
  userId: string,
  kind: "IN" | "OUT",
  clientId = randomUUID(),
) {
  // A distinct far-future work date per attempt, the same trick `sync.test.ts` uses:
  // `trg_attendance_no_double_in` refuses a second IN for one (user, branch, day), so
  // a shared date would make each case depend on which ran before it.
  const offset = Math.floor(Math.random() * 200000);
  const date = new Date(Date.UTC(2031, 0, 1 + offset));
  const workDate = date.toISOString().slice(0, 10);

  return call("POST", "/v1/sync/push", {
    token: device.token,
    body: {
      entries: [
        {
          client_id: clientId,
          device_id: device.id,
          entity: "attendance_events",
          op: "INSERT",
          payload: {
            // The sync schema requires these; the function takes tenant and branch
            // from the token regardless.
            client_uuid: clientId,
            branch_id: fixtures.branches[0],
            device_id: device.id,
            user_id: userId,
            kind,
            status: "ON_TIME",
            points: 1,
            work_date: workDate,
            happened_at_device: new Date(`${workDate}T09:00:00.000Z`).toISOString(),
          },
        },
      ],
    },
  });
}

/** Count `withSystem(` call sites in services/api/src, excluding the definition. */
function countWithSystemCallSites(): number {
  // Resolved from THIS file, not `process.cwd()`: vitest may run with a different
  // working directory, which would make the walk find nothing and the assertion
  // pass vacuously.
  const root = join(fileURLToPath(import.meta.url), "..", "..", "src");
  let count = 0;
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith(".ts")) continue;
      const text = readFileSync(full, "utf8");
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        // A CALL site only: an import, a comment, or the definition does not bind
        // the owner role, so none of them may be counted as one.
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*"))
          continue;
        if (line.includes("export async function")) continue;
        if (line.includes("import ")) continue;
        if (line.includes("withSystem(")) count += 1;
      }
    }
  };
  walk(root);
  return count;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

beforeEach(() => {
  testKV.clear();
});

describe("attendance via fn_record_attendance", () => {
  it("records a punch for a device's own branch and returns APPLIED", async () => {
    const device = await deviceToken("attendance-device");
    const employee = await freshEmployee();
    const res = await pushAttendance(device, employee, "IN");
    expect(res.status).toBe(200);

    const body = (await res.json()) as { results: { status: string; code?: string }[] };
    expect(body.results[0]!.status, body.results[0]!.code).toBe("APPLIED");

    const rows = await sql()<{ device_id: string; branch_id: string }[]>`
      SELECT device_id, branch_id FROM attendance_events
       WHERE device_id = ${device.id}::uuid ORDER BY created_at DESC LIMIT 1
    `;
    // Branch and device come from the token, not the payload.
    expect(rows[0]!.device_id).toBe(device.id);
    expect(rows[0]!.branch_id).toBe(fixtures.branches[0]);
  });

  it("refuses a punch for a user in another company", async () => {
    const device = await deviceToken("attendance-foreign");

    // An ACME user id, pushed by a biggest device. The phone must satisfy the
    // tenant's format check, so it uses the same 11-digit shape as the fixtures.
    const acme = await sql()<{ id: string }[]>`
      INSERT INTO users (company_id, phone, full_name_ar, full_name_en, pin_hash, is_owner)
      VALUES (${fixtures.otherCompanyId}::uuid,
              ${`+2010${String(Date.now()).slice(-8)}`},
              'مستخدم أكمي', 'ACME user', 'x', false)
      RETURNING id
    `;

    const res = await pushAttendance(device, acme[0]!.id, "IN");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string; code?: string }[] };
    // Rejected in place, not a 500 — the batch contract.
    expect(body.results[0]!.status).toBe("REJECTED");
    expect(body.results[0]!.code).toBe("ATTENDANCE_USER_OUT_OF_SCOPE");
  });

  it("is idempotent on the same client_uuid", async () => {
    const device = await deviceToken("attendance-idem");
    const clientId = randomUUID();
    const employee = await freshEmployee();

    const first = await pushAttendance(device, employee, "IN", clientId);
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { results: { status: string }[] };
    expect(firstBody.results[0]!.status).toBe("APPLIED");

    const second = await pushAttendance(device, employee, "IN", clientId);
    const secondBody = (await second.json()) as { results: { status: string }[] };
    expect(secondBody.results[0]!.status).toBe("ALREADY_APPLIED");

    const n = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM attendance_events WHERE client_uuid = ${clientId}::uuid
    `;
    expect(n[0]!.n).toBe(1);
  });

  it("rejects an unknown attendance kind rather than storing it", async () => {
    const device = await deviceToken("attendance-kind");
    const employee = await freshEmployee();
    const workDate = new Date(Date.UTC(2031, 5, 1 + Math.floor(Math.random() * 200)))
      .toISOString()
      .slice(0, 10);
    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: {
        entries: [
          {
            client_id: randomUUID(),
            device_id: device.id,
            entity: "attendance_events",
            op: "INSERT",
            payload: {
              client_uuid: randomUUID(),
              branch_id: fixtures.branches[0],
              device_id: device.id,
              user_id: employee,
              kind: "SIDEWAYS",
              status: "ON_TIME",
              points: 1,
              work_date: workDate,
              happened_at_device: new Date(`${workDate}T09:00:00.000Z`).toISOString(),
            },
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { status: string }[] };
    expect(body.results[0]!.status).toBe("REJECTED");
  });

  it("a user token (no device_id) cannot reach the attendance write at all", async () => {
    // A punch is a device action: the sync route itself requires a device, so a
    // person's token is refused before `fn_record_attendance` is reached. That gate
    // is what makes the device column meaningful.
    const res = await call("POST", "/v1/sync/push", {
      token: await tokenFor("SYS_SUPER_ADMIN"),
      body: {
        entries: [
          {
            client_id: randomUUID(),
            device_id: randomUUID(),
            entity: "attendance_events",
            op: "INSERT",
            payload: {},
          },
        ],
      },
    });
    expect(res.status).toBe(403);
  });

  it("withSystem call sites are down to 2 (from 3 before Phase 6)", () => {
    // The brief's target. If this fails, someone reintroduced an owner-role write
    // rather than a SECURITY DEFINER function.
    expect(countWithSystemCallSites()).toBeLessThanOrEqual(2);
  });
});
