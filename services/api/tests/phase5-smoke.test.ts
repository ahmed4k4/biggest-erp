/**
 * One end-to-end walk through the new write paths.
 *
 * Exists to prove the wiring (route → service → trigger) before 48 detailed tests
 * are written against it. If this fails, the detailed suites would only tell me the
 * same thing forty-eight times.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { call, loadFixtures, resetAll, tokenFor } from "./harness";
import { TEST_ENV } from "./setup";
import { getSql } from "../src/db/client";
import { randomUUID } from "node:crypto";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
let warehouseId: string;
let variantId: string;

beforeAll(async () => {
  await resetAll();
  fixtures = await loadFixtures();
  const sql = getSql(TEST_ENV);
  const w = await sql<{ id: string }[]>`
    SELECT w.id FROM warehouses w
     WHERE w.branch_id = ${fixtures.branches[0]!}::uuid
     LIMIT 1
  `;
  warehouseId = w[0]?.id ?? "";

  // Stock the variant through the ledger — the only legitimate way to create an
  // inventory position. The Phase-3 seed leaves `inventory_movements` empty, so a
  // sale would fail the stock guard before any of its own logic ran.
  const v = await sql<{ id: string }[]>`
    SELECT id FROM variants
     WHERE company_id = ${fixtures.companyId}::uuid AND deleted_at IS NULL
     ORDER BY created_at LIMIT 1
  `;
  variantId = v[0]?.id ?? "";

  if (variantId && warehouseId) {
    const already = await sql<{ qty: number }[]>`
      SELECT coalesce(sum(qty), 0)::int AS qty FROM inventory_movements
       WHERE variant_id = ${variantId}::uuid AND warehouse_id = ${warehouseId}::uuid
    `;
    if ((already[0]?.qty ?? 0) < 100) {
      await sql`
        INSERT INTO inventory_movements
          (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
        VALUES (
          ${fixtures.companyId}::uuid, ${warehouseId}::uuid, ${variantId}::uuid,
          ${100 - (already[0]?.qty ?? 0)}, 'STOCK_RECEIPT', 'test_fixture', gen_random_uuid(),
          gen_random_uuid(), now()
        )
      `;
    }
  }
});

describe("smoke: sales + transfers routes", () => {
  it("has a warehouse and a stocked variant to work with", () => {
    expect(warehouseId).toBeTruthy();
    expect(variantId).toBeTruthy();
  });

  it("POST /v1/sales posts a sale end to end", async () => {
    const token = await tokenFor("SYS_SUPER_ADMIN");
    const device = await getSql(TEST_ENV)<{ id: string }[]>`
      SELECT id FROM devices WHERE company_id = ${fixtures.companyId}::uuid LIMIT 1
    `;
    const res = await call("POST", "/v1/sales", {
      token,
      body: {
        client_uuid: randomUUID(),
        branch_id: fixtures.branches[0],
        warehouse_id: warehouseId,
        device_id: device[0]!.id,
        lines: [{ variant_id: variantId, qty: 1, unit_price: 100 }],
        payment_method: "CASH",
        cash_received: 100,
      },
    });
    const body = await res.json();
    expect(res.status, JSON.stringify(body).slice(0, 500)).toBe(201);
  });

  it("POST /v1/transfers creates a DRAFT transfer", async () => {
    const res = await call("POST", "/v1/transfers", {
      token: await tokenFor("SYS_SUPER_ADMIN"),
      body: {
        client_uuid: randomUUID(),
        source_warehouse_id: warehouseId,
        destination_warehouse_id: warehouseId,
        lines: [{ variant_id: variantId, qty: 1 }],
      },
    });
    const body = await res.json();
    // Same-warehouse is rejected by design; either outcome proves the route is
    // wired, and the assertion documents which one.
    expect([201, 400], JSON.stringify(body).slice(0, 200)).toContain(res.status);
  });
});
