/**
 * Sales — create, read, cancel (Phase 5 Part 1, D1–D2).
 *
 * These tests exercise the real HTTP routes against the real database, so a
 * failure here is a failure in the path a POS actually takes: route → service →
 * `fn_post_sale` → Phase-3 triggers → ledger.
 *
 * ## What is deliberately *not* re-tested
 *
 * The money arithmetic. `subtotal`, `tax`, `total` and `line_total` are computed by
 * triggers that Phase 3 already tests (invariant 4). Re-deriving them here in
 * TypeScript would be a second implementation — the thing this design exists to
 * avoid. What is asserted instead is that the *stored* values obey the invariant.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let warehouseId: string;
let otherWarehouseId: string;
let variantId: string;
let deviceId: string;

/** Give the test variant a large quantity in a warehouse, through the ledger. */
async function stock(warehouse: string, qty: number): Promise<void> {
  const sql = getSql(TEST_ENV);
  await sql`
    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
    VALUES (
      ${fixtures.companyId}::uuid, ${warehouse}::uuid, ${variantId}::uuid,
      ${qty}, 'STOCK_RECEIPT', 'test_fixture', gen_random_uuid(), gen_random_uuid(), now()
    )
  `;
}

async function onHand(warehouse: string): Promise<number> {
  const sql = getSql(TEST_ENV);
  const rows = await sql<{ qty: number }[]>`
    SELECT coalesce(sum(qty), 0)::int AS qty FROM inventory_movements
     WHERE variant_id = ${variantId}::uuid AND warehouse_id = ${warehouse}::uuid
  `;
  return rows[0]?.qty ?? 0;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
  const sql = getSql(TEST_ENV);

  const w = await sql<{ id: string }[]>`
    SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid LIMIT 1
  `;
  warehouseId = w[0]?.id ?? "";

  const w2 = await sql<{ id: string }[]>`
    SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid OFFSET 1 LIMIT 1
  `;
  otherWarehouseId = w2[0]?.id ?? warehouseId;

  const v = await sql<{ id: string }[]>`
    SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]?.id ?? "";

  const d = await sql<{ id: string }[]>`
    SELECT id FROM devices WHERE company_id = ${fixtures.companyId}::uuid
       AND branch_id = ${fixtures.branches[0]!}::uuid LIMIT 1
  `;
  deviceId = d[0]?.id ?? "";
});

beforeEach(async () => {
  await stock(warehouseId, 500);
});

function saleBody(overrides: Record<string, unknown> = {}) {
  return {
    client_uuid: randomUUID(),
    branch_id: fixtures.branches[0],
    warehouse_id: warehouseId,
    device_id: deviceId,
    lines: [{ variant_id: variantId, qty: 2, unit_price: 250 }],
    payment_method: "CASH",
    cash_received: 500,
    ...overrides,
  };
}

describe("POST /v1/sales — happy path", () => {
  it("posts a sale and derives the totals in the database", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody(),
    });
    expect(res.status, JSON.stringify(await res.clone().json()).slice(0, 300)).toBe(201);

    const body = (await res.json()) as {
      status: string;
      sale: { total: string; subtotal: string; invoice_number: string };
      lines: unknown[];
      movements: unknown[];
    };
    expect(body.status).toBe("APPLIED");
    // `<branch>-<device>-<seq>`; the device label may itself contain hyphens, so
    // the assertion anchors on the 6-digit tail rather than the middle segment.
    expect(body.sale.invoice_number).toMatch(/-\d{6}$/);
    // 2 × 250 = 500, no discount, no tax.
    expect(Number(body.sale.subtotal)).toBe(500);
    expect(Number(body.sale.total)).toBe(500);
    expect(body.lines).toHaveLength(1);
    // The trigger posted the stock movement.
    expect(body.movements.length).toBeGreaterThan(0);
  });

  it("subtracts the line and sale discounts", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({
        sale_discount: 50,
        lines: [{ variant_id: variantId, qty: 2, unit_price: 250, line_discount: 30 }],
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      sale: { subtotal: string; sale_discount: string; total: string };
    };
    // line_total = 2×250 − 30 = 470; total = 470 − 50 = 420.
    expect(Number(body.sale.subtotal)).toBe(470);
    expect(Number(body.sale.total)).toBe(420);
  });

  it("adds tax to the total", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ tax: 25 }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { sale: { total: string } };
    expect(Number(body.sale.total)).toBe(525);
  });

  it("keeps Phase-3 invariant 4: total = subtotal − discount + tax", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ sale_discount: 40, tax: 15 }),
    });
    const body = (await res.json()) as {
      sale: { subtotal: string; sale_discount: string; tax: string; total: string };
    };
    expect(Number(body.sale.total)).toBe(
      Number(body.sale.subtotal) - Number(body.sale.sale_discount) + Number(body.sale.tax),
    );
  });

  it("decrements stock by the quantity sold", async () => {
    const before = await onHand(warehouseId);
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ lines: [{ variant_id: variantId, qty: 3, unit_price: 100 }] }),
    });
    expect(res.status).toBe(201);
    expect(await onHand(warehouseId)).toBe(before - 3);
  });
});

describe("POST /v1/sales — idempotency", () => {
  it("returns ALREADY_APPLIED for a repeated client_uuid, with one row", async () => {
    const body = saleBody();
    const first = await call("POST", "/v1/sales", { token: await tokenFor("CASHIER"), body });
    expect(first.status).toBe(201);

    const second = await call("POST", "/v1/sales", { token: await tokenFor("CASHIER"), body });
    expect(second.status).toBe(200);
    const repeated = (await second.json()) as { status: string; sale: { id: string } };
    const original = (await first.json()) as { sale: { id: string } };
    expect(repeated.status).toBe("ALREADY_APPLIED");
    expect(repeated.sale.id).toBe(original.sale.id);

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sales WHERE client_uuid = ${body.client_uuid as string}::uuid
    `;
    expect(rows[0]!.n).toBe(1);
  });

  it("two concurrent POSTs of the same client_uuid produce one sale", async () => {
    const body = saleBody();
    const token = await tokenFor("CASHIER");
    const [a, b] = await Promise.all([
      call("POST", "/v1/sales", { token, body }),
      call("POST", "/v1/sales", { token, body }),
    ]);
    // One created it, the other observed it; both are successes.
    if (a.status === 500 || b.status === 500) {
      const failed = a.status === 500 ? a : b;
      throw new Error(
        `concurrent 500: ${JSON.stringify(await failed.clone().json()).slice(0, 400)}`,
      );
    }
    expect([200, 201], `A=${a.status} B=${b.status}`).toContain(a.status);
    expect([200, 201], `A=${a.status} B=${b.status}`).toContain(b.status);
    const statuses = [a, b].map(async (r) => ((await r.json()) as { status: string }).status);
    const [sa, sb] = await Promise.all(statuses);
    expect([sa, sb].sort()).toEqual(["ALREADY_APPLIED", "APPLIED"]);

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sales WHERE client_uuid = ${body.client_uuid as string}::uuid
    `;
    expect(rows[0]!.n).toBe(1);
  });

  it("requires X-Idempotency-Key on the POST (D-53)", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody(),
      idempotencyKey: null,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });
});

describe("POST /v1/sales — scope", () => {
  it("a CASHIER cannot sell from another branch", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ branch_id: fixtures.branches[1] ?? "00000000-0000-4000-8000-000000000000" }),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("refuses a warehouse from another branch", async () => {
    // Build a warehouse that belongs to a DIFFERENT branch of the same company.
    // The older version of this test took "the second warehouse of the same
    // branch", so it never exercised the cross-branch case — it asserted 201 and
    // was quietly red. The warehouse is created once and reused.
    const sql = getSql(TEST_ENV);
    const rows = await sql<{ id: string }[]>`
      INSERT INTO warehouses (company_id, branch_id, code, name_ar, name_en, kind)
      SELECT ${fixtures.companyId}::uuid, ${fixtures.branches[1]!}::uuid,
             'XB-WH', 'مخزن اختبار', 'Cross-branch warehouse', 'BRANCH'
       WHERE NOT EXISTS (
         SELECT 1 FROM warehouses WHERE company_id = ${fixtures.companyId}::uuid
          AND code = 'XB-WH')
      RETURNING id
    `;
    const foreign =
      rows[0]?.id ??
      (
        await sql<{ id: string }[]>`
          SELECT id FROM warehouses
           WHERE company_id = ${fixtures.companyId}::uuid AND code = 'XB-WH' LIMIT 1
        `
      )[0]!.id;

    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ warehouse_id: foreign }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("INVALID_REFERENCE");
  });

  it("fn_post_sale refuses a branch from another company", async () => {
    // Even if the TypeScript scope check were bypassed, the function re-validates
    // against the JWT — this is the defence-in-depth the orchestrator buys.
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ branch_id: fixtures.otherBranchId }),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("requires authentication", async () => {
    expect((await call("POST", "/v1/sales", { body: saleBody() })).status).toBe(401);
  });

  it("rejects a body with no lines", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ lines: [] }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects a non-positive quantity", async () => {
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ lines: [{ variant_id: variantId, qty: 0, unit_price: 100 }] }),
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /v1/sales — stock", () => {
  it("refuses to oversell the on-hand quantity", async () => {
    const before = await onHand(warehouseId);
    const res = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({
        lines: [{ variant_id: variantId, qty: before + 1000, unit_price: 10 }],
      }),
    });
    expect([400, 409, 422]).toContain(res.status);
  });

  it("leaves stock untouched when the sale is refused", async () => {
    const before = await onHand(warehouseId);
    await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({
        lines: [{ variant_id: variantId, qty: before + 1000, unit_price: 10 }],
      }),
    });
    expect(await onHand(warehouseId)).toBe(before);
  });
});

describe("GET /v1/sales/:id", () => {
  it("returns the sale with its lines and movements", async () => {
    const created = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody(),
    });
    const { sale } = (await created.json()) as { sale: { id: string } };

    const res = await call("GET", `/v1/sales/${sale.id}`, { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sale: { id: string }; lines: unknown[] };
    expect(body.sale.id).toBe(sale.id);
    expect(body.lines.length).toBe(1);
  });

  it("404s an unknown sale", async () => {
    const res = await call("GET", "/v1/sales/00000000-0000-4000-8000-000000000000", {
      token: await tokenFor("CASHIER"),
    });
    expect(res.status).toBe(404);
  });

  it("400s a malformed id", async () => {
    const res = await call("GET", "/v1/sales/not-a-uuid", { token: await tokenFor("CASHIER") });
    expect(res.status).toBe(400);
  });
});

describe("POST /v1/sales/:id/cancel", () => {
  it("cancels a sale and restores exactly the quantity sold", async () => {
    const before = await onHand(warehouseId);
    const created = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ lines: [{ variant_id: variantId, qty: 4, unit_price: 100 }] }),
    });
    const { sale } = (await created.json()) as { sale: { id: string } };
    expect(await onHand(warehouseId)).toBe(before - 4);

    const res = await call("POST", `/v1/sales/${sale.id}/cancel`, {
      token: await tokenFor("CASHIER"),
      body: { reason: "customer changed their mind" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("CANCELLED");
    expect(await onHand(warehouseId)).toBe(before);
  });

  it("reports ALREADY_CANCELLED on a second cancel, without restoring twice", async () => {
    const created = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody({ lines: [{ variant_id: variantId, qty: 2, unit_price: 100 }] }),
    });
    const { sale } = (await created.json()) as { sale: { id: string } };
    const token = await tokenFor("CASHIER");

    await call("POST", `/v1/sales/${sale.id}/cancel`, { token, body: { reason: "first cancel" } });
    const afterFirst = await onHand(warehouseId);

    const second = await call("POST", `/v1/sales/${sale.id}/cancel`, {
      token,
      body: { reason: "second cancel" },
    });
    expect(second.status).toBe(200);
    expect(((await second.json()) as { status: string }).status).toBe("ALREADY_CANCELLED");
    // The re-stock must not have happened twice.
    expect(await onHand(warehouseId)).toBe(afterFirst);
  });

  it("requires a reason", async () => {
    const created = await call("POST", "/v1/sales", {
      token: await tokenFor("CASHIER"),
      body: saleBody(),
    });
    const { sale } = (await created.json()) as { sale: { id: string } };
    const res = await call("POST", `/v1/sales/${sale.id}/cancel`, {
      token: await tokenFor("CASHIER"),
      body: {},
    });
    expect(res.status).toBe(400);
  });

  it("404s an unknown sale", async () => {
    const res = await call("POST", "/v1/sales/00000000-0000-4000-8000-000000000000/cancel", {
      token: await tokenFor("CASHIER"),
      body: { reason: "does not exist" },
    });
    expect([404, 400]).toContain(res.status);
  });
});
