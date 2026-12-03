/**
 * Cashbox report (Phase 6).
 *
 * `fn_cashbox_report` exists to replace an N+1: five queries plus one per movement
 * kind, on a mobile connection. These cases prove the document it returns is
 * *right*, not only that it is one call — an aggregation that is fast and wrong is
 * worse than the queries it replaced.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;

const sql = () => getSql(TEST_ENV);

/** A till of its own per case — only one OPEN session is allowed per cashbox. */
async function openSession(opening: number): Promise<string> {
  const box = await sql()<{ id: string }[]>`
    INSERT INTO cashboxes (company_id, branch_id, name, currency)
    VALUES (${fixtures.companyId}::uuid, ${fixtures.branches[0]!}::uuid,
            ${`report-${randomUUID().slice(0, 8)}`}, 'EGP')
    RETURNING id
  `;
  const rows = await sql()<{ id: string }[]>`
    INSERT INTO cashbox_sessions
      (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
    VALUES (${fixtures.companyId}::uuid, ${box[0]!.id}::uuid, ${fixtures.branches[0]!}::uuid,
            ${fixtures.users.BRANCH_MANAGER.id}::uuid, ${opening}, gen_random_uuid())
    RETURNING id
  `;
  return rows[0]!.id;
}

async function move(sessionId: string, kind: string, amount: number): Promise<void> {
  await sql()`
    INSERT INTO cash_movements (company_id, session_id, kind, amount, note, client_uuid, happened_at_device)
    VALUES (${fixtures.companyId}::uuid, ${sessionId}::uuid, ${kind}::cash_movement_kind,
            ${amount}, 'report test', gen_random_uuid(), now())
  `;
}

function report(id: string, token?: string) {
  return call("GET", `/v1/cashbox-sessions/${id}/report`, {
    token: token ?? "",
  });
}

interface Report {
  session_id: string;
  opening_balance: string;
  expected_cash: string;
  sales_count: number;
  returns_count: number;
  expenses_count: number;
  is_open: boolean;
  breakdown: { kind: string; count: number; amount: string }[];
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
});

beforeEach(() => {
  testKV.clear();
});

describe("GET /v1/cashbox-sessions/:id/report", () => {
  it("aggregates the movements by kind and totals them correctly", async () => {
    const id = await openSession(1000);
    // CASH_SALE and RETURN_CASH are constrained to carry a sale reference in
    // Phase 3 (`cash_movements_sale_required_for_sale_kinds`), so this case uses the
    // kinds that are free-standing. The aggregation under test is identical: it
    // groups by kind and sums the signed amounts.
    await move(id, "DEPOSIT", 300);
    await move(id, "DEPOSIT", 200);
    await move(id, "EXPENSE", 50);
    await move(id, "WITHDRAWAL", 100);
    await move(id, "EXPENSE", 25);

    const res = await report(id, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Report;

    // opening 1000 + 500 (deposits) - 75 (expenses) - 100 (withdrawal)
    expect(Number(body.expected_cash)).toBe(1325);
    expect(body.expenses_count).toBe(2);
    expect(body.returns_count).toBe(0);
    expect(body.is_open).toBe(true);
    // `jsonb_build_object` renders these as JSON numbers, so the client receives
    // 1000, not "1000" — the money fields are numbers in this document by design.
    expect(Number(body.opening_balance)).toBe(1000);

    const deposit = body.breakdown.find((b) => b.kind === "DEPOSIT");
    expect(deposit?.count).toBe(2);
    expect(Number(deposit?.amount)).toBe(500);
    const expense = body.breakdown.find((b) => b.kind === "EXPENSE");
    expect(expense?.count).toBe(2);
    expect(Number(expense?.amount)).toBe(75);
  });

  it("returns every kind in the breakdown, including the ones with no movements", async () => {
    const id = await openSession(500);
    await move(id, "DEPOSIT", 10);

    const body = (await (await report(id, await tokenFor("BRANCH_MANAGER"))).json()) as Report;
    // A stable shape matters: the UI renders a fixed table and must not branch on
    // which kinds happen to exist today.
    expect(body.breakdown.map((b) => b.kind).sort()).toEqual(
      ["CASH_SALE", "DEPOSIT", "EXPENSE", "RETURN_CASH", "WITHDRAWAL"].sort(),
    );
    const expense = body.breakdown.find((b) => b.kind === "EXPENSE");
    expect(expense?.count).toBe(0);
    expect(Number(expense?.amount)).toBe(0);
  });

  it("reports an empty session as zero movements with the opening balance intact", async () => {
    const id = await openSession(750);
    const body = (await (await report(id, await tokenFor("BRANCH_MANAGER"))).json()) as Report;

    expect(Number(body.expected_cash)).toBe(750);
    expect(body.sales_count).toBe(0);
    expect(body.expenses_count).toBe(0);
    expect(body.returns_count).toBe(0);
    expect(body.breakdown.every((b) => b.count === 0)).toBe(true);
  });

  it("reports the closed figures once the till is closed", async () => {
    const id = await openSession(400);
    await move(id, "DEPOSIT", 100);

    const closed = await call("POST", `/v1/cashbox-sessions/${id}/close`, {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { counted_balance: 500, client_uuid: randomUUID() },
    });
    expect(closed.status).toBe(200);

    const body = (await (await report(id, await tokenFor("BRANCH_MANAGER"))).json()) as Report & {
      counted_closing: string;
      difference: string;
      closed_at: string | null;
    };
    expect(body.is_open).toBe(false);
    expect(body.closed_at).not.toBeNull();
    expect(Number(body.counted_closing)).toBe(500);
    expect(Number(body.difference)).toBe(0);
  });

  it("refuses a session in another branch of the same company", async () => {
    // A till in branch B, read by a manager scoped to branch A.
    const box = await sql()<{ id: string }[]>`
      INSERT INTO cashboxes (company_id, branch_id, name, currency)
      VALUES (${fixtures.companyId}::uuid, ${fixtures.branches[1]!}::uuid,
              ${`report-b-${randomUUID().slice(0, 8)}`}, 'EGP')
      RETURNING id
    `;
    const session = await sql()<{ id: string }[]>`
      INSERT INTO cashbox_sessions
        (company_id, cashbox_id, branch_id, opened_by, opening_balance, client_uuid)
      VALUES (${fixtures.companyId}::uuid, ${box[0]!.id}::uuid, ${fixtures.branches[1]!}::uuid,
              NULL, 100, gen_random_uuid())
      RETURNING id
    `;

    const res = await report(session[0]!.id, await tokenFor("BRANCH_MANAGER"));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("lets an ACCOUNTANT read a report (cashbox.read) but not close", async () => {
    const id = await openSession(200);
    const res = await report(id, await tokenFor("ACCOUNTANT"));
    expect(res.status).toBe(200);

    // And the same account is refused the close, which is the distinction the
    // matrix encodes: read a till, do not count it.
    const close = await call("POST", `/v1/cashbox-sessions/${id}/close`, {
      token: await tokenFor("ACCOUNTANT"),
      body: { counted_balance: 200, client_uuid: randomUUID() },
    });
    expect(close.status).toBe(403);
  });

  it("refuses a CASHIER — they hold no cashbox.read", async () => {
    const id = await openSession(200);
    const res = await report(id, await tokenFor("CASHIER"));
    expect([400, 403]).toContain(res.status);
  });
});
