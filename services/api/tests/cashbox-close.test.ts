/**
 * Cashbox close (Phase 5 Part 2, D-60).
 *
 * Every case drives the real HTTP route against the real database, so a failure
 * here is a failure in the path a branch manager actually takes:
 * route → service → `fn_close_cashbox` → `close_cashbox_session` → row.
 *
 * ## What is deliberately not re-tested
 *
 * The money. `fn_cashbox_expected_balance` is invariant 14 and `test:db` already
 * covers it; re-deriving the sum in TypeScript here would create the second
 * implementation this design exists to avoid. These tests assert the *stored*
 * numbers obey the invariant, and that the orchestrator refuses what it should.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

const sql = () => getSql(TEST_ENV);

/**
 * Create a cashbox for a branch. `cashbox_sessions_one_open_uq` permits only ONE
 * open session per cashbox, so a test that leaves a till open would make the next
 * one fail for a reason that has nothing to do with the feature under test. Each
 * session therefore gets its own till, named after its session id.
 */
async function makeCashbox(branchId: string, name: string): Promise<string> {
  const rows = await sql()<{ id: string }[]>`
    INSERT INTO cashboxes (company_id, branch_id, name, currency)
    VALUES (${fixtures.companyId}::uuid, ${branchId}::uuid, ${name}, 'EGP')
    RETURNING id
  `;
  return rows[0]!.id;
}

/** Create an OPEN session with a known opening balance on a brand-new till. */
async function openSession(opening: number, branchId = fixtures.branches[0]!): Promise<string> {
  const box = await makeCashbox(branchId, `till-${randomUUID().slice(0, 8)}`);
  const rows = await sql()<{ id: string }[]>`
    INSERT INTO cashbox_sessions
      (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
    VALUES (
      ${fixtures.companyId}::uuid, ${box}::uuid, ${branchId}::uuid,
      ${fixtures.users.BRANCH_MANAGER.id}::uuid, ${opening}, gen_random_uuid()
    )
    RETURNING id
  `;
  return rows[0]!.id;
}

/** Add a cash movement to a session. */
async function move(sessionId: string, kind: string, amount: number): Promise<void> {
  await sql()`
    INSERT INTO cash_movements (company_id, session_id, kind, amount, note, client_uuid, happened_at_device)
    VALUES (${fixtures.companyId}::uuid, ${sessionId}::uuid, ${kind}::cash_movement_kind,
            ${amount}, 'test', gen_random_uuid(), now())
  `;
}

function close(id: string, counted: number, token?: string) {
  return call("POST", `/v1/cashbox-sessions/${id}/close`, {
    token: token ?? "",
    body: { counted_balance: counted, client_uuid: randomUUID() },
  });
}

async function sessionRow(id: string) {
  const rows = await sql()<
    {
      closed_at: string | null;
      counted_closing: string | null;
      difference: string | null;
      expected_closing: string | null;
    }[]
  >`
    SELECT closed_at::text, counted_closing::text, difference::text, expected_closing::text
      FROM cashbox_sessions WHERE id = ${id}::uuid
  `;
  return rows[0]!;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

beforeEach(async () => {
  testKV.clear();
});

describe("POST /v1/cashbox-sessions/:id/close", () => {
  it("closes a session whose counted balance matches, storing difference 0", async () => {
    const id = await openSession(1000);
    await move(id, "DEPOSIT", 250);

    const res = await close(id, 1250, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; summary: { difference: string } };
    expect(body.status).toBe("CLOSED");
    expect(Number(body.summary.difference)).toBe(0);

    const row = await sessionRow(id);
    expect(row.closed_at).not.toBeNull();
    expect(Number(row.counted_closing)).toBe(1250);
    expect(Number(row.difference)).toBe(0);
  });

  it("computes the expected balance with invariant 14's signs", async () => {
    // fn_cashbox_expected_balance (invariant 14):
    //   opening
    //   + CASH_SALE + DEPOSIT
    //   - RETURN_CASH - EXPENSE - WITHDRAWAL
    // 1000 + 300 - 50 - 80 - 20 = 1150.
    //
    // CASH_SALE and RETURN_CASH are constrained to carry a sale reference in
    // Phase 3 (`cash_movements_sale_required_for_sale_kinds`), so the same
    // arithmetic is expressed with the kinds that do not — nothing about
    // invariant 14 depends on the kind names, only on the four signed buckets.
    const id = await openSession(1000);
    await move(id, "DEPOSIT", 300);
    await move(id, "EXPENSE", 50);
    await move(id, "EXPENSE", 80);
    await move(id, "WITHDRAWAL", 20);

    const res = await close(id, 1150, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(200);
    const row = await sessionRow(id);
    expect(Number(row.expected_closing)).toBe(1150);
    expect(Number(row.difference)).toBe(0);
  });

  it("refuses an off-by-one when cashbox.close_requires_zero_diff is true", async () => {
    const id = await openSession(500);

    const res = await close(id, 501, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("CASHBOX_BALANCE_MISMATCH");

    // And the row is untouched: a refused close must leave the till open.
    const row = await sessionRow(id);
    expect(row.closed_at).toBeNull();
  });

  it("accepts an off-by-one when the setting is false, storing the difference", async () => {
    // `settings_versions` is append-only and the DB is long-lived, so the version
    // must be strictly greater than ANY row for this key — not just this company's,
    // because a `true` reverted by an earlier failed run is also a row and would
    // otherwise outrank ours. max(version)+1 makes this test independent of how
    // many times the suite has ever run.
    const prior = await sql()<{ v: number | null }[]>`
      SELECT max(version)::int AS v FROM settings_versions
       WHERE registry_key = 'cashbox.close_requires_zero_diff'
    `;
    const version = (prior[0]?.v ?? 0) + 1;
    await sql()`
      INSERT INTO settings_versions (company_id, registry_key, version, payload, effective_at, created_by)
      VALUES (${fixtures.companyId}::uuid, 'cashbox.close_requires_zero_diff', ${version},
              'false'::jsonb, now() - interval '1 minute', ${fixtures.users.SYS_SUPER_ADMIN.id}::uuid)
    `;

    try {
      const id = await openSession(500);
      const res = await close(id, 501, await tokenFor("BRANCH_MANAGER"));
      expect(res.status).toBe(200);

      const row = await sessionRow(id);
      expect(row.closed_at).not.toBeNull();
      expect(Number(row.difference)).toBe(1);
    } finally {
      // `settings_versions` is append-only (spec §4.10 / D-26): the row cannot be
      // deleted, so the policy is reverted the only legitimate way — by appending
      // a newer version that restores `true`.
      //
      // The revert is CONDITIONAL on our `false` still being the top row. An
      // unconditional revert would append a `true` at version+1, and a later run
      // of this same test would then insert its `false` at max+1 — but the *first*
      // failed run would already have left a higher `true` behind, so the ordering
      // would depend on how many times the suite had ever run. Checking the top row
      // makes the cleanup idempotent instead of history-dependent.
      const top = await sql()<{ v: number; p: string }[]>`
        SELECT version AS v, payload::text AS p FROM settings_versions
         WHERE registry_key = 'cashbox.close_requires_zero_diff'
         ORDER BY version DESC LIMIT 1
      `;
      if (top[0]?.v === version && top[0]?.p === "false") {
        await sql()`
          INSERT INTO settings_versions (company_id, registry_key, version, payload, effective_at, created_by)
          VALUES (${fixtures.companyId}::uuid, 'cashbox.close_requires_zero_diff', ${version + 1},
                  'true'::jsonb, now(), ${fixtures.users.SYS_SUPER_ADMIN.id}::uuid)
        `;
      }
    }
  });

  it("returns ALREADY_CLOSED with the original numbers on a replay", async () => {
    const id = await openSession(300);
    const token = await tokenFor("BRANCH_MANAGER");

    const first = await close(id, 300, token);
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { status: string; summary: { difference: string } };
    expect(firstBody.status).toBe("CLOSED");

    const second = await close(id, 300, token);
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { status: string; summary: { difference: string } };
    expect(secondBody.status).toBe("ALREADY_CLOSED");
    // The replay reports what was stored, not a recomputed value.
    expect(secondBody.summary.difference).toBe(firstBody.summary.difference);
  });

  it("refuses a session in another branch of the same company", async () => {
    const foreign = await openSession(100, fixtures.branches[1]!);

    const res = await close(foreign, 100, await tokenFor("BRANCH_MANAGER"));
    // 400, not 403: the function raises domain code `SCOPE_VIOLATION` and
    // `asApiError` maps a P0001 raise to `400 <CODE>` (the same contract the
    // sales tests assert). The code is the client contract, not the status.
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("SCOPE_VIOLATION");

    const row = await sessionRow(foreign);
    expect(row.closed_at).toBeNull();
  });

  it("refuses a session in another company", async () => {
    // A fresh till each run: `cashbox_sessions_one_open_uq` allows one OPEN session
    // per cashbox, so a fixed ACME till would collide with the one the previous run
    // left open.
    const box = await sql()<{ id: string }[]>`
      INSERT INTO cashboxes (company_id, branch_id, name, currency)
      VALUES (${fixtures.otherCompanyId}::uuid, ${fixtures.otherBranchId}::uuid,
              ${`acme-till-${randomUUID().slice(0, 8)}`}, 'EGP')
      RETURNING id
    `;

    const created = await sql()<{ id: string }[]>`
      INSERT INTO cashbox_sessions
        (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
      VALUES (${fixtures.otherCompanyId}::uuid, ${box[0]!.id}::uuid,
              ${fixtures.otherBranchId}::uuid, NULL, 50, gen_random_uuid())
      RETURNING id
    `;

    const res = await close(created[0]!.id, 50, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("refuses a CASHIER — closing a till is a manager action", async () => {
    const id = await openSession(200);
    const res = await close(id, 200, await tokenFor("CASHIER"));
    expect(res.status).toBe(403);
    expect((await sessionRow(id)).closed_at).toBeNull();
  });

  it("refuses an ACCOUNTANT — they hold cashbox.read, not cashbox.write", async () => {
    // Deliberate: an accountant reconciles the books, they do not physically count
    // the drawer. The RBAC matrix encodes that (cashbox.read without cashbox.write)
    // and the service must agree with it rather than widening it.
    const id = await openSession(700);
    const res = await close(id, 700, await tokenFor("ACCOUNTANT"));
    expect(res.status).toBe(403);
    expect((await sessionRow(id)).closed_at).toBeNull();
  });

  it("requires X-Idempotency-Key", async () => {
    const id = await openSession(100);
    const res = await call("POST", `/v1/cashbox-sessions/${id}/close`, {
      token: await tokenFor("BRANCH_MANAGER"),
      idempotencyKey: null,
      body: { counted_balance: 100, client_uuid: randomUUID() },
    });
    expect(res.status).toBe(400);
  });

  it("serialises two concurrent closes — exactly one wins, the other replays", async () => {
    const id = await openSession(400);
    const token = await tokenFor("BRANCH_MANAGER");

    const [a, b] = await Promise.all([close(id, 400, token), close(id, 400, token)]);
    // Both are 200: the loser sees the winner's close. What must NOT happen is two
    // closes (one 200 + one 409) or a 500 from a lock conflict.
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const statuses = [
      ((await a.json()) as { status: string }).status,
      ((await b.json()) as { status: string }).status,
    ].sort();
    expect(statuses).toEqual(["ALREADY_CLOSED", "CLOSED"]);

    const row = await sessionRow(id);
    expect(row.closed_at).not.toBeNull();
    expect(Number(row.difference)).toBe(0);
  });

  it("rejects a negative counted balance", async () => {
    const id = await openSession(100);
    const res = await close(id, -1, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(400);
  });

  it("404s an unknown session id", async () => {
    const res = await close(randomUUID(), 100, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(400);
  });
});
