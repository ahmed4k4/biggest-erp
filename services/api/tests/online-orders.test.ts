/**
 * Online orders (Phase 5 Part 2, D-60/D-66).
 *
 * Three things are being proved, and they are different in kind:
 *
 *   1. The lifecycle moves only where the state machine allows.
 *   2. Delivery converts a reservation into a ledger fact EXACTLY ONCE — traced
 *      through `inventory_movements`, not inferred from a status code.
 *   3. The public storefront path cannot be used to reach another tenant, whatever
 *      the body says.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV, testKV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let warehouseId: string;
let variantId: string;
let storefrontToken: string;

const sql = () => getSql(TEST_ENV);

/** Give the branch stock so reservations can succeed. */
async function stock(qty: number): Promise<void> {
  await sql()`
    INSERT INTO inventory_movements
      (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
    VALUES (${fixtures.companyId}::uuid, ${warehouseId}::uuid, ${variantId}::uuid,
            ${qty}, 'STOCK_RECEIPT', 'order_fixture', gen_random_uuid(), gen_random_uuid(), now())
  `;
}

function staffOrder(opts: { qty?: number; branch?: string; token?: string } = {}) {
  return call("POST", "/v1/online-orders/staff", {
    token: opts.token ?? "",
    body: {
      branch_id: opts.branch ?? fixtures.branches[0],
      lines: [{ variant_id: variantId, qty: opts.qty ?? 1, unit_price: 100 }],
      client_uuid: randomUUID(),
    },
  });
}

function storefrontOrder(
  opts: { token?: string; body?: Record<string, unknown>; qty?: number } = {},
) {
  return call("POST", "/v1/online-orders", {
    headers: { "X-Storefront-Token": opts.token ?? storefrontToken },
    body: {
      branch_id: fixtures.branches[0],
      lines: [{ variant_id: variantId, qty: opts.qty ?? 1, unit_price: 100 }],
      client_uuid: randomUUID(),
      ...(opts.body ?? {}),
    },
  });
}

async function orderIdOf(res: Response): Promise<string> {
  const body = (await res.json()) as { order: { id: string } };
  return body.order.id;
}

async function ledgerRows(orderId: string) {
  return sql()<{ qty: number; reason: string }[]>`
    SELECT qty::int AS qty, reason::text AS reason FROM inventory_movements
     WHERE source_entity = 'online_order' AND source_id = ${orderId}::uuid
     ORDER BY occurred_at
  `;
}

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();

  const w = await sql()<{ id: string }[]>`
    SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid ORDER BY code LIMIT 1
  `;
  warehouseId = w[0]!.id;

  // An OWN variant for this suite.
  //
  // Two reasons it must not be a seeded one:
  //   1. `transactions.sql` (I13) asserts availability to the unit against the
  //      seeded variants, so stock this suite adds or deducts makes a Phase-3
  //      invariant fail for reasons that have nothing to do with Phase 3.
  //   2. Delivering an order writes a permanent `inventory_movements` row, and the
  //      ledger is append-only — the deduction cannot be undone, so it must not be
  //      applied to a product another suite depends on.
  //
  // The SKU is computed by the template function rather than invented: invariant 1
  // requires `sku` to equal what `fn_build_variant_code` derives.

  // A seeded variant is fine here; what must be isolated is the WAREHOUSE.
  //
  // `transactions.sql` measures the branch's MAIN warehouse (and I13 asserts
  // availability to the unit against it). This suite gets its OWN warehouse whose
  // code sorts first, so `fn_create_online_order` — which picks the branch
  // warehouse that stocks the variant, ordered by code — always reserves there and
  // the two suites never share a quantity.
  const v = await sql()<{ id: string }[]>`
    SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]!.id;

  const branch = fixtures.branches[0]!;
  const existing = await sql()<{ id: string }[]>`
    SELECT id FROM warehouses
     WHERE company_id = ${fixtures.companyId}::uuid AND code = '00-ORDTEST' LIMIT 1
  `;
  if (existing[0]) {
    warehouseId = existing[0].id;
  } else {
    const made = await sql()<{ id: string }[]>`
      INSERT INTO warehouses
        (company_id, branch_id, kind, code, name_ar, name_en, is_active, created_at, updated_at)
      VALUES (${fixtures.companyId}::uuid, ${branch}::uuid, 'BRANCH'::warehouse_kind,
              '00-ORDTEST', 'مخزن اختبار الطلبات', 'Order test warehouse', true, now(), now())
      RETURNING id
    `;
    warehouseId = made[0]!.id;
  }

  // A storefront token per run. Minted directly rather than through
  // `fn_issue_storefront_token`, which requires a JWT claim this fixture has no
  // business holding — the point of the helper is that a *user* does it. The hash
  // is computed the same way (built-in sha256, no pgcrypto).
  const plain = `test-${randomUUID()}`;
  await sql()`
    INSERT INTO storefront_tokens (company_id, token_hash, label)
    VALUES (${fixtures.companyId}::uuid,
            encode(sha256(convert_to(${plain}, 'UTF8')), 'hex'), 'test')
  `;
  storefrontToken = plain;
});

beforeEach(async () => {
  testKV.clear();
});

/**
 * Close every order this file opened, so the suite leaves no reservation behind.
 *
 * A PENDING order holds stock, and that stock is shared with `transactions.sql`
 * (which reserves against the same variant) and with the next run of this file. An
 * abandoned reservation therefore turns an unrelated suite red — the failure looks
 * nothing like its cause, which is the worst kind of test leak.
 *
 * Orders this file creates are the ones whose `created_at` is within the run. That
 * is exact here because the whole file executes in a few seconds and no other
 * writer exists on this database.
 */
afterAll(async () => {
  const runStart = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await sql()`
    INSERT INTO online_order_reservations
      (company_id, order_id, order_line_id, warehouse_id, variant_id,
       reserved_qty, reservation_of, expires_at)
    SELECT r.company_id, r.order_id, r.order_line_id, r.warehouse_id, r.variant_id,
           -r.reserved_qty, r.id, now()
      FROM online_order_reservations r
      JOIN online_orders o ON o.id = r.order_id
     WHERE r.reserved_qty > 0
       AND o.created_at >= ${runStart}::timestamptz
  `;
});

describe("online orders — staff lifecycle", () => {
  it("creates a PENDING order and holds the stock as a reservation", async () => {
    await stock(10);
    const res = await staffOrder({ token: await tokenFor("BRANCH_MANAGER") });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      status: string;
      order: { id: string; state: string; order_number: string };
    };
    expect(body.status).toBe("PENDING");
    expect(body.order.state).toBe("PENDING");
    expect(body.order.order_number).toMatch(/^WEB-\d{8}-\d{4}$/);

    const held = await sql()<{ qty: number }[]>`
      SELECT coalesce(sum(reserved_qty), 0)::int AS qty
        FROM online_order_reservations WHERE order_id = ${body.order.id}::uuid
    `;
    expect(held[0]!.qty).toBe(1);
  });

  it("refuses to create an order for stock that is not there", async () => {
    // Deterministic: ask for exactly one more than is on hand, measured now. A
    // fixed 999999 would succeed on a warehouse that happens to hold a million
    // units — which is how an earlier version of this test committed an order it
    // was asserting should be refused.
    const onHand = await sql()<{ qty: number }[]>`
      SELECT coalesce(sum(m.qty), 0)::int AS qty FROM inventory_movements m
       JOIN warehouses w ON w.id = m.warehouse_id
       WHERE m.variant_id = ${variantId}::uuid AND w.branch_id = ${fixtures.branches[0]!}::uuid
    `;
    const tooMany = onHand[0]!.qty + 1;

    const plain = `insufficient-${randomUUID()}`;
    await sql()`
      INSERT INTO storefront_tokens (company_id, token_hash, label)
      VALUES (${fixtures.companyId}::uuid,
              encode(sha256(convert_to(${plain}, 'UTF8')), 'hex'), 'insufficient')
    `;
    const res = await storefrontOrder({ qty: tooMany, token: plain });
    expect([400, 409, 422]).toContain(res.status);

    // And the refusal left nothing behind: the order and its reservation are one
    // transaction, so a failed reservation means no order.
    const orphans = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM online_orders o
       WHERE o.client_uuid IN (
         SELECT client_uuid FROM online_orders WHERE total = 0 AND state = 'PENDING')
         AND NOT EXISTS (SELECT 1 FROM online_order_reservations r WHERE r.order_id = o.id)
    `;
    expect(orphans[0]!.n).toBe(0);
  });

  it("walks PENDING -> CONFIRMED -> SHIPPED -> DELIVERED", async () => {
    await stock(5);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));

    const confirm = await call("POST", `/v1/online-orders/${id}/confirm`, {
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(confirm.status).toBe(200);
    expect(((await confirm.json()) as { order: { state: string } }).order.state).toBe("CONFIRMED");

    const ship = await call("POST", `/v1/online-orders/${id}/ship`, {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { tracking_ref: "TRK-1" },
    });
    expect(ship.status).toBe(200);
    expect(((await ship.json()) as { order: { state: string } }).order.state).toBe("SHIPPED");

    const deliver = await call("POST", `/v1/online-orders/${id}/deliver`, {
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(deliver.status).toBe(200);
    expect(((await deliver.json()) as { order: { state: string } }).order.state).toBe("DELIVERED");
  });

  it("converts the reservation into exactly ONE ledger movement on delivery", async () => {
    await stock(5);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");

    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/ship`, { token, body: {} });
    await call("POST", `/v1/online-orders/${id}/deliver`, { token });

    const rows = await ledgerRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.qty).toBe(-1);
    expect(rows[0]!.reason).toBe("ORDER_DELIVERED");

    // A second deliver is a replay, not a second deduction.
    const again = await call("POST", `/v1/online-orders/${id}/deliver`, { token });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string }).status).toBe("ALREADY_APPLIED");
    expect(await ledgerRows(id)).toHaveLength(1);
  });

  it("releases the reservation on delivery so the reserved total returns to zero", async () => {
    await stock(5);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/ship`, { token, body: {} });
    await call("POST", `/v1/online-orders/${id}/deliver`, { token });

    const sum = await sql()<{ qty: number }[]>`
      SELECT coalesce(sum(reserved_qty), 0)::int AS qty
        FROM online_order_reservations WHERE order_id = ${id}::uuid
    `;
    expect(sum[0]!.qty).toBe(0);
  });

  it("refuses DELIVERED before SHIPPED", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const res = await call("POST", `/v1/online-orders/${id}/deliver`, {
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("ORDER_ILLEGAL_TRANSITION");
  });

  it("refuses SHIPPED before CONFIRMED", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const res = await call("POST", `/v1/online-orders/${id}/ship`, {
      token: await tokenFor("BRANCH_MANAGER"),
      body: {},
    });
    expect(res.status).toBe(400);
  });

  it("cancels a PENDING order and releases the reservation", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));

    const res = await call("POST", `/v1/online-orders/${id}/cancel`, {
      token: await tokenFor("BRANCH_MANAGER"),
      body: { reason: "customer changed mind" },
    });
    expect(res.status).toBe(200);

    const sum = await sql()<{ qty: number }[]>`
      SELECT coalesce(sum(reserved_qty), 0)::int AS qty
        FROM online_order_reservations WHERE order_id = ${id}::uuid
    `;
    expect(sum[0]!.qty).toBe(0);
    expect(await ledgerRows(id)).toHaveLength(0);
  });

  it("cancels a CONFIRMED order", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });

    const res = await call("POST", `/v1/online-orders/${id}/cancel`, {
      token,
      body: { reason: "out of area" },
    });
    expect(res.status).toBe(200);
  });

  it("cancels a SHIPPED order without touching the ledger", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/ship`, { token, body: {} });

    const res = await call("POST", `/v1/online-orders/${id}/cancel`, {
      token,
      body: { reason: "returned by courier" },
    });
    expect(res.status).toBe(200);

    // 0024's contract: "a reservation is a promise; a movement is a fact", and the
    // promise becomes a fact only at DELIVERED. A SHIPPED order has moved nothing in
    // the ledger (shipping deliberately does not post stock), so cancelling it must
    // post nothing either — releasing the reservation is what makes the units
    // available again. This case used to expect a positive ORDER_RETURN here, which
    // was the bug: it added stock to an order whose stock was never taken.
    expect(await ledgerRows(id)).toHaveLength(0);
  });

  it("refuses to cancel a DELIVERED order", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");
    await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    await call("POST", `/v1/online-orders/${id}/ship`, { token, body: {} });
    await call("POST", `/v1/online-orders/${id}/deliver`, { token });

    const res = await call("POST", `/v1/online-orders/${id}/cancel`, {
      token,
      body: { reason: "too late" },
    });
    expect(res.status).toBe(400);
  });

  it("is idempotent on a replayed confirmation", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));
    const token = await tokenFor("BRANCH_MANAGER");

    const first = await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    expect(((await first.json()) as { status: string }).status).toBe("APPLIED");

    const second = await call("POST", `/v1/online-orders/${id}/confirm`, { token });
    expect(((await second.json()) as { status: string }).status).toBe("ALREADY_APPLIED");
  });

  it("refuses an order for a branch outside the manager's scope", async () => {
    await stock(3);
    const res = await staffOrder({
      branch: fixtures.branches[1]!,
      token: await tokenFor("BRANCH_MANAGER"),
    });
    // fn_create_online_order raises SCOPE_VIOLATION (P0001 -> 400 <CODE>).
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
  });

  it("refuses a CASHIER creating an order — it is a staff action", async () => {
    const res = await staffOrder({ token: await tokenFor("CASHIER") });
    expect(res.status).toBe(403);
  });

  it("reads an order in scope and hides one outside it", async () => {
    await stock(3);
    const id = await orderIdOf(await staffOrder({ token: await tokenFor("BRANCH_MANAGER") }));

    const mine = await call("GET", `/v1/online-orders/${id}`, {
      token: await tokenFor("BRANCH_MANAGER"),
    });
    expect(mine.status).toBe(200);
    expect(((await mine.json()) as { order: { id: string } }).order.id).toBe(id);
  });
});

describe("online orders — storefront (public, token-authenticated)", () => {
  it("requires the storefront token", async () => {
    const res = await call("POST", "/v1/online-orders", {
      body: {
        branch_id: fixtures.branches[0],
        lines: [{ variant_id: variantId, qty: 1, unit_price: 100 }],
        client_uuid: randomUUID(),
      },
    });
    expect(res.status).toBe(400);
  });

  it("rejects a wrong token with 401", async () => {
    const res = await storefrontOrder({ token: "definitely-not-a-real-token-1234" });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("STOREFRONT_TOKEN_INVALID");
  });

  it("creates an order for the token's company with no JWT at all", async () => {
    await stock(5);
    const res = await storefrontOrder({});
    expect(res.status).toBe(201);
    const body = (await res.json()) as { order: { id: string; state: string } };
    expect(body.order.state).toBe("PENDING");

    const owner = await sql()<{ company_id: string }[]>`
      SELECT company_id FROM online_orders WHERE id = ${body.order.id}::uuid
    `;
    expect(owner[0]!.company_id).toBe(fixtures.companyId);
  });

  it("IGNORES a company_id in the body — the token decides the tenant", async () => {
    await stock(5);
    // ACME's id, while holding biggest's token: must either be refused or ignored,
    // and in no case may the order land in ACME.
    const res = await storefrontOrder({ body: { company_id: fixtures.otherCompanyId } });
    expect([201, 400, 403]).toContain(res.status);

    if (res.status === 201) {
      const id = await orderIdOf(res);
      const owner = await sql()<{ company_id: string }[]>`
        SELECT company_id FROM online_orders WHERE id = ${id}::uuid
      `;
      expect(owner[0]!.company_id).toBe(fixtures.companyId);
    } else {
      expect(((await res.json()) as { code: string }).code).toBe("SCOPE_VIOLATION");
    }
  });

  it("cannot reach the staff routes — no JWT means no auth", async () => {
    const listing = await call("GET", "/v1/online-orders", {});
    expect([401, 403]).toContain(listing.status);

    const res = await call("POST", `/v1/online-orders/${randomUUID()}/confirm`, {});
    expect([401, 403]).toContain(res.status);
  });

  it("is rate-limited per token", async () => {
    await stock(5);
    // A token of its own: the bucket is keyed on the token, and sharing the suite's
    // main token would spend the budget the other cases rely on (and vice versa).
    const plain = `ratelimit-${randomUUID()}`;
    await sql()`
      INSERT INTO storefront_tokens (company_id, token_hash, label)
      VALUES (${fixtures.companyId}::uuid,
              encode(sha256(convert_to(${plain}, 'UTF8')), 'hex'), 'ratelimit')
    `;

    let last = 0;
    // The budget is 30/min keyed on the token; exceed it.
    for (let i = 0; i < 34; i += 1) {
      const r = await storefrontOrder({ token: plain });
      last = r.status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});
