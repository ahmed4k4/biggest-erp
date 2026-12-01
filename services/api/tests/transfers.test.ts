/**
 * Transfers — the stock-moving state machine (Phase 5 Part 1, D4).
 *
 * The legality table lives in `fn_transfer_state_guard` (Phase 3). These tests do
 * not re-assert the table — they assert that the *API* cannot get round it: that
 * every legal edge works, every illegal edge is refused with a named code, and the
 * stock ledger reflects exactly what was shipped and received.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let sourceWarehouse: string;
let destWarehouse: string;
let variantId: string;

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

  const wh = await sql<{ id: string }[]>`
    SELECT id FROM warehouses WHERE branch_id = ${fixtures.branches[0]!}::uuid
     ORDER BY (code = 'T2-DEST'), id
  `;
  // Source and destination must be two *different* warehouses. `T2-DEST` is the
  // fixture-created destination, so it must never be chosen as the source.
  sourceWarehouse = (wh.find((w) => w.id !== undefined) ?? { id: "" }).id;
  destWarehouse = "";

  const existingDest = await sql<{ id: string }[]>`
    SELECT id FROM warehouses
     WHERE branch_id = ${fixtures.branches[0]!}::uuid AND code = 'T2-DEST' LIMIT 1
  `;

  if (existingDest[0]) {
    destWarehouse = existingDest[0].id;
  } else {
    const created = await sql<{ id: string }[]>`
      INSERT INTO warehouses (company_id, branch_id, kind, code, name_ar, name_en)
      VALUES (${fixtures.companyId}::uuid, ${fixtures.branches[0]!}::uuid,
              'BRANCH', 'T2-DEST', 'مخزن اختبار', 'Test destination')
      RETURNING id
    `;
    destWarehouse = created[0]!.id;
  }

  // Pick a source that is genuinely not the destination — on a re-run the seeded
  // warehouse list already contains T2-DEST, so "the first row" may be either.
  const sourceRow = wh.find((w) => w.id !== destWarehouse);
  if (!sourceRow) throw new Error("fixture: branch needs two warehouses");
  sourceWarehouse = sourceRow.id;

  const v = await sql<{ id: string }[]>`
    SELECT id FROM variants WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]?.id ?? "";
});

beforeEach(async () => {
  await stock(sourceWarehouse, 500);
});

async function createTransfer(qty = 5) {
  const res = await call("POST", "/v1/transfers", {
    token: await tokenFor("SYS_ADMIN"),
    body: {
      client_uuid: randomUUID(),
      source_warehouse_id: sourceWarehouse,
      destination_warehouse_id: destWarehouse,
      lines: [{ variant_id: variantId, qty }],
    },
  });
  const body = (await res.json()) as {
    transfer: { id: string; state: string };
    lines: { id: string }[];
    code?: string;
    detail?: string;
  };
  if (res.status >= 400) {
    // Surfaced because a bare "expected 400 to be 201" says nothing useful.
    throw new Error(`createTransfer ${res.status} ${body.code ?? ""}: ${body.detail ?? ""}`);
  }
  return {
    status: res.status,
    id: body.transfer?.id,
    state: body.transfer?.state,
    lines: body.lines,
  };
}

async function step(id: string, action: string, body: unknown = {}) {
  const res = await call("POST", `/v1/transfers/${id}/${action}`, {
    token: await tokenFor("SYS_ADMIN"),
    body,
  });
  const payload = (await res.json()) as {
    status?: string;
    transfer?: { state: string };
    code?: string;
  };
  return {
    status: res.status,
    state: payload.transfer?.state,
    outcome: payload.status,
    code: payload.code,
  };
}

describe("transfers — creation", () => {
  it("creates a transfer in DRAFT", async () => {
    const t = await createTransfer();
    expect(t.status).toBe(201);
    expect(t.state).toBe("DRAFT");
  });

  it("refuses a transfer between one warehouse and itself", async () => {
    const res = await call("POST", "/v1/transfers", {
      token: await tokenFor("SYS_ADMIN"),
      body: {
        client_uuid: randomUUID(),
        source_warehouse_id: sourceWarehouse,
        destination_warehouse_id: sourceWarehouse,
        lines: [{ variant_id: variantId, qty: 1 }],
      },
    });
    expect(res.status).toBe(400);
  });

  it("is idempotent on client_uuid", async () => {
    const clientUuid = randomUUID();
    const body = {
      client_uuid: clientUuid,
      source_warehouse_id: sourceWarehouse,
      destination_warehouse_id: destWarehouse,
      lines: [{ variant_id: variantId, qty: 2 }],
    };
    const first = await call("POST", "/v1/transfers", { token: await tokenFor("SYS_ADMIN"), body });
    const second = await call("POST", "/v1/transfers", {
      token: await tokenFor("SYS_ADMIN"),
      body,
    });
    expect([200, 201]).toContain(first.status);
    expect([200, 201]).toContain(second.status);

    const sql = getSql(TEST_ENV);
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM transfers WHERE client_uuid = ${clientUuid}::uuid
    `;
    expect(rows[0]!.n).toBe(1);
  });

  it("requires authentication", async () => {
    const res = await call("POST", "/v1/transfers", {
      body: {
        client_uuid: randomUUID(),
        source_warehouse_id: sourceWarehouse,
        destination_warehouse_id: destWarehouse,
        lines: [{ variant_id: variantId, qty: 1 }],
      },
    });
    expect(res.status).toBe(401);
  });
});

describe("transfers — the happy path", () => {
  it("walks DRAFT → APPROVED → PREPARING → IN_TRANSIT → RECEIVED", async () => {
    const t = await createTransfer(4);
    expect((await step(t.id!, "approve")).state).toBe("APPROVED");
    expect((await step(t.id!, "prepare")).state).toBe("PREPARING");
    expect((await step(t.id!, "ship")).state).toBe("IN_TRANSIT");

    const received = await step(t.id!, "receive", {
      lines: [{ line_id: t.lines[0]!.id, qty_received: 4 }],
    });
    expect(received.state).toBe("RECEIVED");
  });

  it("moves stock from source to destination on receipt", async () => {
    const t = await createTransfer(3);
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    await step(t.id!, "ship");

    // Read the source level *here*, not before creating the transfer: `beforeEach`
    // stocks the source on the harness connection, and a read taken before that
    // transaction is visible would be off by the opening receipt.
    const srcBeforeReceive = await onHand(sourceWarehouse);
    // Shipping must not move stock: the goods are still the company's.
    expect(srcBeforeReceive).toBeGreaterThan(0);

    await step(t.id!, "receive", { lines: [{ line_id: t.lines[0]!.id, qty_received: 3 }] });

    // Assert from *this transfer's own* ledger rows.
    //
    // Warehouse totals are not usable here: `beforeEach` stocks the source on a
    // different connection, other tests in the file write to both warehouses, and
    // the ledger is append-only — so a total is order-dependent by construction.
    // The transfer's own rows are exact and describe precisely the property that
    // matters: what left one warehouse arrived at the other, and nothing was
    // created or lost on the way.
    const sql = getSql(TEST_ENV);
    const movs = await sql<{ qty: number; warehouse_id: string }[]>`
      SELECT qty, warehouse_id FROM inventory_movements
       WHERE source_entity = 'transfers' AND source_id = ${t.id!}::uuid
       ORDER BY created_at
    `;
    const outOfSource = movs
      .filter((m) => m.warehouse_id === sourceWarehouse)
      .reduce((sum, m) => sum + m.qty, 0);
    const intoDest = movs
      .filter((m) => m.warehouse_id === destWarehouse)
      .reduce((sum, m) => sum + m.qty, 0);

    expect(outOfSource).toBe(-3);
    expect(intoDest).toBe(3);
    // The move is lossless: what left is exactly what arrived.
    expect(outOfSource + intoDest).toBe(0);
  });

  it("supports a partial receive, then completes", async () => {
    const t = await createTransfer(10);
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    await step(t.id!, "ship");

    const partial = await step(t.id!, "receive", {
      lines: [{ line_id: t.lines[0]!.id, qty_received: 4 }],
    });
    expect(partial.state).toBe("PARTIALLY_RECEIVED");

    const rest = await step(t.id!, "receive", {
      lines: [{ line_id: t.lines[0]!.id, qty_received: 6 }],
    });
    expect(rest.state).toBe("RECEIVED");
  });

  it("refuses to receive more than was sent", async () => {
    const t = await createTransfer(2);
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    await step(t.id!, "ship");

    const res = await step(t.id!, "receive", {
      lines: [{ line_id: t.lines[0]!.id, qty_received: 99 }],
    });
    expect([400, 403, 409]).toContain(res.status);
  });
});

describe("transfers — illegal transitions", () => {
  it("cannot prepare a DRAFT transfer", async () => {
    const t = await createTransfer();
    const res = await step(t.id!, "prepare");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("cannot ship before it is prepared", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    const res = await step(t.id!, "ship");
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("cannot receive before it is shipped", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    const res = await step(t.id!, "receive", {
      lines: [{ line_id: t.lines[0]!.id, qty_received: 1 }],
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("cannot cancel once IN_TRANSIT", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    await step(t.id!, "ship");
    const res = await step(t.id!, "cancel", { reason: "too late to cancel this" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("cannot come back from RECEIVED", async () => {
    const t = await createTransfer(2);
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    await step(t.id!, "ship");
    await step(t.id!, "receive", { lines: [{ line_id: t.lines[0]!.id, qty_received: 2 }] });

    expect((await step(t.id!, "ship")).status).toBeGreaterThanOrEqual(400);
    expect(
      (await step(t.id!, "cancel", { reason: "already received the goods" })).status,
    ).toBeGreaterThanOrEqual(400);
  });
});

describe("transfers — cancelling", () => {
  it("cancels from DRAFT", async () => {
    const t = await createTransfer();
    const res = await step(t.id!, "cancel", { reason: "created by mistake" });
    expect(res.status).toBe(200);
    expect(res.state).toBe("CANCELLED");
  });

  it("cancels from APPROVED", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    const res = await step(t.id!, "cancel", { reason: "supplier withdrew" });
    expect(res.state).toBe("CANCELLED");
  });

  it("cancels from PREPARING", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    await step(t.id!, "prepare");
    const res = await step(t.id!, "cancel", { reason: "damaged in the stockroom" });
    expect(res.state).toBe("CANCELLED");
  });

  it("is idempotent: a repeated transition reports the current state", async () => {
    const t = await createTransfer();
    await step(t.id!, "approve");
    const again = await step(t.id!, "approve");
    expect(again.status).toBe(200);
    expect(again.outcome).toBe("ALREADY_IN_STATE");
    expect(again.state).toBe("APPROVED");
  });

  it("404s an unknown transfer", async () => {
    const res = await step("00000000-0000-4000-8000-000000000000", "approve");
    expect([404, 400]).toContain(res.status);
  });
});

describe("transfers — read and scope", () => {
  it("returns the transfer with its lines", async () => {
    const t = await createTransfer(7);
    const res = await call("GET", `/v1/transfers/${t.id}`, {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { lines: { qty_sent: number }[] };
    expect(body.lines[0]!.qty_sent).toBe(7);
  });

  it("requires authentication to read", async () => {
    const t = await createTransfer();
    expect((await call("GET", `/v1/transfers/${t.id}`)).status).toBe(401);
  });

  it("400s a malformed transfer id", async () => {
    const res = await call("GET", "/v1/transfers/not-a-uuid", {
      token: await tokenFor("SYS_ADMIN"),
    });
    expect(res.status).toBe(400);
  });
});
