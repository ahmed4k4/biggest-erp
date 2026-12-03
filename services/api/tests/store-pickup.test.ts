/**
 * Store pickup (Phase 6).
 *
 * Pickup is the second way an order reaches a customer: they collect it. Stock
 * behaves exactly as it does for delivery — the reservation becomes a ledger row
 * once — which is the property most worth proving, because a double deduction at
 * the counter is invisible until someone counts the shelf.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let warehouseId: string;
let variantId: string;

const sql = () => getSql(TEST_ENV);

/** A warehouse of our own so stock assertions cannot drift the shared fixture. */
async function ensurePickupWarehouse(): Promise<string> {
  const existing = await sql()<{ id: string }[]>`
    SELECT id FROM warehouses
     WHERE company_id = ${fixtures.companyId}::uuid AND code = '00-PICKUP' LIMIT 1
  `;
  if (existing[0]) return existing[0].id;
  const made = await sql()<{ id: string }[]>`
    INSERT INTO warehouses
      (company_id, branch_id, kind, code, name_ar, name_en, is_active, created_at, updated_at)
    VALUES (${fixtures.companyId}::uuid, ${fixtures.branches[0]!}::uuid, 'BRANCH'::warehouse_kind,
            '00-PICKUP', 'مخزن الاستلام', 'Pickup warehouse', true, now(), now())
    RETURNING id
  `;
  return made[0]!.id;
}

async function stock(qty: number): Promise<void> {
  await sql()`
    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
    VALUES (${fixtures.companyId}::uuid, ${warehouseId}::uuid, ${variantId}::uuid,
            ${qty}, 'STOCK_RECEIPT', 'pickup_fixture', gen_random_uuid(), gen_random_uuid(), now())
  `;
}

function createOrder(opts: {
  fulfillment?: "DELIVERY" | "PICKUP";
  pickupBranch?: string | null;
  branch?: string;
  token?: string;
}) {
  return call("POST", "/v1/online-orders/staff", {
    token: opts.token ?? "",
    body: {
      branch_id: opts.branch ?? fixtures.branches[0],
      lines: [{ variant_id: variantId, qty: 1, unit_price: 100 }],
      client_uuid: randomUUID(),
      ...(opts.fulfillment ? { fulfillment_type: opts.fulfillment } : {}),
      ...(opts.pickupBranch !== undefined ? { pickup_branch_id: opts.pickupBranch } : {}),
    },
  });
}

async function orderId(res: Response): Promise<string> {
  const body = (await res.json()) as { order: { id: string } };
  return body.order.id;
}

async function ledgerRows(id: string) {
  return sql()<{ qty: number; reason: string }[]>`
    SELECT qty::int AS qty, reason::text AS reason FROM inventory_movements
     WHERE source_entity = 'online_order' AND source_id = ${id}::uuid ORDER BY occurred_at
  `;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
  warehouseId = await ensurePickupWarehouse();

  const v = await sql()<{ id: string }[]>`
    SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]!.id;
});

beforeEach(() => {
  testKV.clear();
});

afterAll(async () => {
  // Release anything this file left holding, so the next suite sees clean stock.
  await sql()`
    INSERT INTO online_order_reservations
      (company_id, order_id, order_line_id, warehouse_id, variant_id,
       reserved_qty, reservation_of, expires_at)
    SELECT r.company_id, r.order_id, r.order_line_id, r.warehouse_id, r.variant_id,
           -r.reserved_qty, r.id, now()
      FROM online_order_reservations r
      JOIN online_orders o ON o.id = r.order_id
     WHERE r.reserved_qty > 0 AND o.created_at::date = current_date
  `;
});

describe("store pickup", () => {
  it("creates a PICKUP order that names its branch", async () => {
    await stock(10);
    const res = await createOrder({
      fulfillment: "PICKUP",
      pickupBranch: fixtures.branches[0],
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      order: { fulfillment_type: string; pickup_branch_id: string; state: string };
    };
    expect(body.order.fulfillment_type).toBe("PICKUP");
    expect(body.order.pickup_branch_id).toBe(fixtures.branches[0]);
    expect(body.order.state).toBe("PENDING");
  });

  it("defaults to DELIVERY when no fulfillment is given", async () => {
    await stock(10);
    const res = await createOrder({ token: await tokenFor("BRANCH_MANAGER") });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      order: { fulfillment_type: string; pickup_branch_id: string | null };
    };
    expect(body.order.fulfillment_type).toBe("DELIVERY");
    expect(body.order.pickup_branch_id).toBeNull();
  });

  it("refuses a PICKUP order with no branch", async () => {
    await stock(10);
    const res = await createOrder({
      fulfillment: "PICKUP",
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("ORDER_PICKUP_BRANCH_REQUIRED");
  });

  it("refuses a pickup branch outside the caller's scope", async () => {
    await stock(10);
    const res = await createOrder({
      fulfillment: "PICKUP",
      pickupBranch: fixtures.branches[1]!,
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("moves CONFIRMED -> PICKED_UP and writes exactly one ledger row", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(
      await createOrder({ fulfillment: "PICKUP", pickupBranch: fixtures.branches[0], token }),
    );

    await call("POST", `/v1/online-orders/${id}/confirm`, { token });

    const picked = await call("POST", `/v1/online-orders/${id}/pickup`, { token });
    expect(picked.status).toBe(200);
    const body = (await picked.json()) as { status: string; order: { state: string } };
    expect(body.status).toBe("APPLIED");
    expect(body.order.state).toBe("PICKED_UP");

    const rows = await ledgerRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.qty).toBe(-1);
  });

  it("releases the reservation so the reserved total returns to zero", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(
      await createOrder({ fulfillment: "PICKUP", pickupBranch: fixtures.branches[0], token }),
    );
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/pickup`, { token });

    const sum = await sql()<{ q: number }[]>`
      SELECT coalesce(sum(reserved_qty), 0)::int AS q
        FROM online_order_reservations WHERE order_id = ${id}::uuid
    `;
    expect(sum[0]!.q).toBe(0);
  });

  it("refuses a second pickup — a replay, not a second deduction", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(
      await createOrder({ fulfillment: "PICKUP", pickupBranch: fixtures.branches[0], token }),
    );
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/pickup`, { token });

    const again = await call("POST", `/v1/online-orders/${id}/pickup`, { token });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string }).status).toBe("ALREADY_APPLIED");
    expect(await ledgerRows(id)).toHaveLength(1);
  });

  it("refuses pickup before confirmation", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(
      await createOrder({ fulfillment: "PICKUP", pickupBranch: fixtures.branches[0], token }),
    );

    const res = await call("POST", `/v1/online-orders/${id}/pickup`, { token });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("ORDER_ILLEGAL_TRANSITION");
  });

  it("refuses pickup of a DELIVERY order", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(await createOrder({ token }));
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });

    const res = await call("POST", `/v1/online-orders/${id}/pickup`, { token });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("ORDER_NOT_FOR_PICKUP");
  });

  it("still allows delivery to finish a DELIVERY order", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(await createOrder({ token }));
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/ship`, { token, body: {} });

    const res = await call("POST", `/v1/online-orders/${id}/deliver`, { token });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { order: { state: string } }).order.state).toBe("DELIVERED");
  });

  it("refuses pickup by a CASHIER with no orders.write", async () => {
    await stock(10);
    const token = await tokenFor("BRANCH_MANAGER");
    const id = await orderId(
      await createOrder({ fulfillment: "PICKUP", pickupBranch: fixtures.branches[0], token }),
    );
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });

    const res = await call("POST", `/v1/online-orders/${id}/pickup`, {
      token: await tokenFor("CASHIER"),
    });
    expect([400, 403]).toContain(res.status);
  });
});
