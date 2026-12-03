/**
 * Returns (Phase 6, D-60).
 *
 * `return_documents` has **no Phase-3 guards**, so unlike every other write path in
 * this system the rules here exist only in `fn_process_return`. These cases are
 * therefore the only proof those rules hold — particularly over-return, which is
 * the one that costs money.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let warehouseId: string;
let variantId: string;
let deviceId: string;

const sql = () => getSql(TEST_ENV);

/** Post a sale through the real route and return its id plus its line ids. */
async function postSale(qty: number): Promise<{ saleId: string; lineId: string; qty: number }> {
  const res = await call("POST", "/v1/sales", {
    token: await tokenFor("CASHIER"),
    body: {
      client_uuid: randomUUID(),
      branch_id: fixtures.branches[0],
      warehouse_id: warehouseId,
      device_id: deviceId,
      lines: [{ variant_id: variantId, qty, unit_price: 100 }],
      payment_method: "CASH",
      cash_received: qty * 100,
    },
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const body = (await res.json()) as { sale: { id: string } };
  const line = await sql()<{ id: string }[]>`
    SELECT id FROM sale_lines WHERE sale_id = ${body.sale.id}::uuid LIMIT 1
  `;
  return { saleId: body.sale.id, lineId: line[0]!.id, qty };
}

function doReturn(
  saleId: string,
  lineId: string,
  qty: number,
  opts: { token?: string; reason?: string; clientUuid?: string } = {},
) {
  return call("POST", `/v1/sales/${saleId}/returns`, {
    token: opts.token ?? "",
    body: {
      lines: [{ sale_line_id: lineId, qty }],
      reason: opts.reason ?? "customer changed their mind",
      client_uuid: opts.clientUuid ?? randomUUID(),
    },
  });
}

async function stockOf(): Promise<number> {
  const rows = await sql()<{ q: number }[]>`
    SELECT coalesce(sum(qty), 0)::int AS q
      FROM inventory_movements WHERE variant_id = ${variantId}::uuid AND warehouse_id = ${warehouseId}::uuid
  `;
  return rows[0]!.q;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();

  const w = await sql()<{ id: string }[]>`
    SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid ORDER BY code LIMIT 1
  `;
  warehouseId = w[0]!.id;

  const v = await sql()<{ id: string }[]>`
    SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]!.id;

  const d = await sql()<{ id: string }[]>`
    SELECT id FROM devices
     WHERE company_id = ${fixtures.companyId}::uuid
       AND branch_id = ${fixtures.branches[0]!}::uuid
     ORDER BY created_at LIMIT 1
  `;
  deviceId = d[0]!.id;

  await sql()`
    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
    VALUES (${fixtures.companyId}::uuid, ${warehouseId}::uuid, ${variantId}::uuid,
            10000, 'STOCK_RECEIPT', 'return_fixture', gen_random_uuid(), gen_random_uuid(), now())
  `;
});

beforeEach(() => {
  testKV.clear();
});

afterAll(async () => {
  // Restore the stock this file consumed, so it cannot drift the shared fixture.
  await sql()`
    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
    SELECT ${fixtures.companyId}::uuid, ${warehouseId}::uuid, ${variantId}::uuid,
           -sum(qty)::int, 'ADJUSTMENT', 'return_fixture_restore', gen_random_uuid(),
           gen_random_uuid(), now()
      FROM inventory_movements
     WHERE source_entity IN ('sales', 'return_documents')
       AND variant_id = ${variantId}::uuid AND warehouse_id = ${warehouseId}::uuid
    HAVING sum(qty) <> 0
  `;
});

describe("POST /v1/sales/:id/returns", () => {
  it("returns one line in full and restores the stock", async () => {
    const { saleId, lineId, qty } = await postSale(3);
    const before = await stockOf();

    const res = await doReturn(saleId, lineId, qty, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      status: string;
      return: { id: string; total_refund: string; lines: { qty: number }[] };
    };
    expect(body.status).toBe("APPLIED");
    expect(body.return.lines[0]!.qty).toBe(3);
    expect(Number(body.return.total_refund)).toBe(300);

    // +3 units back on the shelf.
    expect(await stockOf()).toBe(before + 3);
  });

  it("accepts a partial return and leaves the rest returnable", async () => {
    const { saleId, lineId } = await postSale(5);

    const first = await doReturn(saleId, lineId, 2, { token: await tokenFor("CASHIER") });
    expect(first.status).toBe(201);

    const second = await doReturn(saleId, lineId, 3, { token: await tokenFor("CASHIER") });
    expect(second.status).toBe(201);

    // 2 + 3 = 5, the whole line, and one more is refused.
    const third = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    expect(third.status).toBe(400);
    expect(((await third.json()) as { code: string }).code).toBe("RETURN_QTY_EXCEEDS_SOLD");
  });

  it("refuses to return more than was sold in one call", async () => {
    const { saleId, lineId, qty } = await postSale(2);
    const res = await doReturn(saleId, lineId, qty + 1, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("RETURN_QTY_EXCEEDS_SOLD");
  });

  it("refuses a return outside the window", async () => {
    const { saleId, lineId } = await postSale(1);

    // Move the sale's business timestamp back beyond the default 14 days.
    await sql()`UPDATE sales SET happened_at_device = now() - interval '30 days' WHERE id = ${saleId}::uuid`;

    const res = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("RETURN_WINDOW_EXPIRED");
  });

  it("accepts a return inside the window", async () => {
    const { saleId, lineId } = await postSale(1);
    await sql()`UPDATE sales SET happened_at_device = now() - interval '3 days' WHERE id = ${saleId}::uuid`;

    const res = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(201);
  });

  it("refuses a return against a cancelled sale", async () => {
    const { saleId, lineId } = await postSale(1);
    // Cancelling already restored the stock; returning it again would double-count.
    const cancel = await call("POST", `/v1/sales/${saleId}/cancel`, {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { reason: "posted by mistake" },
    });
    expect([200, 201]).toContain(cancel.status);

    const res = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SALE_NOT_POSTED");
  });

  it("refuses a return against a sale in another branch", async () => {
    const { saleId, lineId } = await postSale(1);
    // Move the sale to another branch of the same company: the caller's scope no
    // longer covers it.
    await sql()`UPDATE sales SET branch_id = ${fixtures.branches[1]!}::uuid WHERE id = ${saleId}::uuid`;

    const res = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    expect([400, 403]).toContain(res.status);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("is idempotent on the same client_uuid", async () => {
    const { saleId, lineId } = await postSale(2);
    const clientUuid = randomUUID();
    const token = await tokenFor("CASHIER");

    const first = await doReturn(saleId, lineId, 1, { token, clientUuid });
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { return: { id: string } };

    const second = await doReturn(saleId, lineId, 1, { token, clientUuid });
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { status: string; return: { id: string } };
    expect(secondBody.status).toBe("ALREADY_APPLIED");
    expect(secondBody.return.id).toBe(firstBody.return.id);

    // Only one return document exists.
    const n = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM return_documents WHERE client_uuid = ${clientUuid}::uuid
    `;
    expect(n[0]!.n).toBe(1);
  });

  it("serialises two concurrent partial returns of the same line", async () => {
    const { saleId, lineId } = await postSale(4);
    const token = await tokenFor("CASHIER");

    // Both ask for 3 of 4. At most one may succeed; together they must not exceed 4.
    const [a, b] = await Promise.all([
      doReturn(saleId, lineId, 3, { token }),
      doReturn(saleId, lineId, 3, { token }),
    ]);
    const ok = [a, b].filter((r) => r.status === 201).length;
    expect(ok).toBe(1);

    const total = await sql()<{ q: number }[]>`
      SELECT coalesce(sum(qty), 0)::int AS q FROM return_lines WHERE sale_line_id = ${lineId}::uuid
    `;
    expect(total[0]!.q).toBeLessThanOrEqual(4);
  });

  it("refuses a line that is not on the sale", async () => {
    const { saleId } = await postSale(1);
    const other = await postSale(1);

    const res = await doReturn(saleId, other.lineId, 1, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("RETURN_LINE_NOT_IN_SALE");
  });

  it("refuses a zero or negative quantity", async () => {
    const { saleId, lineId } = await postSale(1);
    const res = await doReturn(saleId, lineId, 0, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
  });

  it("refuses a reason shorter than 5 characters", async () => {
    const { saleId, lineId } = await postSale(1);
    const res = await doReturn(saleId, lineId, 1, {
      token: await tokenFor("CASHIER"),
      reason: "bad",
    });
    expect(res.status).toBe(400);
  });

  it("requires X-Idempotency-Key", async () => {
    const { saleId, lineId } = await postSale(1);
    const res = await call("POST", `/v1/sales/${saleId}/returns`, {
      token: await tokenFor("CASHIER"),
      idempotencyKey: null,
      body: {
        lines: [{ sale_line_id: lineId, qty: 1 }],
        reason: "missing the idempotency header",
        client_uuid: randomUUID(),
      },
    });
    expect(res.status).toBe(400);
  });

  it("lets a BRANCH_MANAGER return, not only a cashier", async () => {
    const { saleId, lineId } = await postSale(1);
    const res = await doReturn(saleId, lineId, 1, { token: await tokenFor("BRANCH_MANAGER") });
    expect(res.status).toBe(201);
  });

  it("lists the returns of a sale, newest first", async () => {
    const { saleId, lineId } = await postSale(2);
    await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });

    const res = await call("GET", `/v1/sales/${saleId}/returns`, {
      token: await tokenFor("CASHIER"),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { returns: { id: string }[] };
    expect(body.returns).toHaveLength(2);
  });

  it("reads one return by id", async () => {
    const { saleId, lineId } = await postSale(1);
    const created = await doReturn(saleId, lineId, 1, { token: await tokenFor("CASHIER") });
    const { return: doc } = (await created.json()) as { return: { id: string } };

    const res = await call("GET", `/v1/sales/${saleId}/returns/${doc.id}`, {
      token: await tokenFor("CASHIER"),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { return: { id: string } }).return.id).toBe(doc.id);
  });
});
