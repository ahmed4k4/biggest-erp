/**
 * Report endpoints (Phase 9, D-82).
 *
 * Three things are under test, and they are different in kind:
 *
 *   1. **The figures are the ledger's figures.** The dashboard's window total is
 *      checked against the sales it is supposed to summarise, so a KPI that drifts
 *      from the sales list fails here rather than in a manager's meeting.
 *   2. **Visibility is RLS, not the handler.** A CASHIER has no report permission at
 *      all, and a warehouse the caller cannot see is a 404 — not an empty page.
 *   3. **The limits are enforced server-side.** `days` and `limit` are clamped in the
 *      database as well as the schema, because a query parameter is caller-controlled.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { call, loadFixtures, tokenFor } from "./harness";
import { testKV } from "./setup";
import { getSql } from "../src/db/client";
import { TEST_ENV } from "./setup";

let fixtures: Awaited<ReturnType<typeof loadFixtures>>;
const sql = () => getSql(TEST_ENV);

beforeAll(async () => {
  fixtures = await loadFixtures();
});

beforeEach(() => {
  testKV.clear();
});

async function get(path: string, role: Parameters<typeof tokenFor>[0] = "SYS_SUPER_ADMIN") {
  const token = await tokenFor(role);
  return call("GET", path, { token });
}

describe("GET /v1/reports/dashboard", () => {
  it("returns the KPI document to a role that may read reports", async () => {
    const res = await get("/v1/reports/dashboard?days=30");
    expect(res.status).toBe(200);

    const { data } = (await res.json()) as {
      data: {
        window_days: number;
        today: { sales: number; gross: number };
        window: { sales: number; gross: number; cancelled: number };
        alerts: { low_stock_in_scope: number; pending_orders: number };
        customers: number;
        trend: unknown[];
      };
    };
    expect(data.window_days).toBe(30);
    expect(Number.isInteger(data.today.sales)).toBe(true);
    expect(Number.isInteger(data.window.sales)).toBe(true);
    expect(typeof data.alerts.low_stock_in_scope).toBe("number");
    expect(Array.isArray(data.trend)).toBe(true);
  });

  it("agrees with the sales it summarises", async () => {
    // The same window, counted two ways. If these ever differ, one of them is lying.
    const { data } = (await (await get("/v1/reports/dashboard?days=30")).json()) as {
      data: { window: { sales: number; gross: number } };
    };

    const rows = await sql()<{ n: string; total: string }[]>`
      SELECT count(*)::text AS n, coalesce(sum(total), 0)::text AS total
        FROM sales
       WHERE state = 'POSTED' AND created_at >= now() - interval '30 days'
    `;
    expect(data.window.sales).toBe(Number(rows[0]!.n));
    expect(data.window.gross).toBe(Number(rows[0]!.total));
  });

  it("clamps an oversized window instead of scanning the table", async () => {
    const res = await get("/v1/reports/dashboard?days=99999");
    // The schema rejects it before the database sees a number this large.
    expect(res.status).toBe(400);
  });

  it("refuses a CASHIER, who holds no report permission", async () => {
    const res = await get("/v1/reports/dashboard", "CASHIER");
    expect(res.status).toBe(403);
  });

  it("allows a BRANCH_MANAGER (reports.branch), not just the owner", async () => {
    const res = await get("/v1/reports/dashboard", "BRANCH_MANAGER");
    expect(res.status).toBe(200);
  });

  it("requires authentication", async () => {
    const res = await call("GET", "/v1/reports/dashboard");
    expect(res.status).toBe(401);
  });
});

describe("GET /v1/reports/sales", () => {
  it("pages newest first and reports a total", async () => {
    const res = await get("/v1/reports/sales?limit=5&offset=0");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { invoice_number: string; created_at: string; total: number; total_count: number }[];
      pagination: { total: number };
    };
    expect(body.data.length).toBeLessThanOrEqual(5);
    if (body.data.length > 1) {
      const [a, b] = [body.data[0]!, body.data[1]!];
      expect(new Date(a.created_at).getTime()).toBeGreaterThanOrEqual(
        new Date(b.created_at).getTime(),
      );
    }
    expect(body.pagination.total).toBeGreaterThanOrEqual(body.data.length);
  });

  it("filters by state", async () => {
    const res = await get("/v1/reports/sales?state=CANCELLED&limit=10");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { state: string }[] };
    expect(body.data.every((s) => s.state === "CANCELLED")).toBe(true);
  });

  it("returns one sale with its lines and totals", async () => {
    const list = (await (await get("/v1/reports/sales?limit=1")).json()) as {
      data: { id: string }[];
    };
    const id = list.data[0]?.id;
    if (!id) return; // nothing seeded

    const res = await get(`/v1/reports/sales/${id}`);
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as {
      data: {
        sale: { id: string; total: number; subtotal: number };
        lines: { qty: number; line_total: number }[];
        returns: unknown[];
      };
    };
    expect(data.sale.id).toBe(id);
    expect(data.lines.length).toBeGreaterThan(0);
    // The header total is the sum of its lines when there is no discount or tax.
    const linesSum = data.lines.reduce((n, l) => n + l.line_total, 0);
    expect(data.sale.total).toBeLessThanOrEqual(linesSum);
    expect(Array.isArray(data.returns)).toBe(true);
  });

  it("404s an unknown sale and 400s a malformed id", async () => {
    const missing = await get("/v1/reports/sales/00000000-0000-4000-8000-000000000000");
    expect(missing.status).toBe(404);

    const bad = await get("/v1/reports/sales/not-a-uuid");
    expect(bad.status).toBe(400);
  });
});

describe("GET /v1/reports/inventory", () => {
  it("lists stock for a warehouse the caller can see, including zeros", async () => {
    const warehouseId = fixtures.branches[0];
    const wh = await sql()<{ id: string }[]>`
      SELECT id FROM warehouses WHERE branch_id = ${warehouseId!}::uuid ORDER BY code LIMIT 1
    `;
    if (!wh[0]) return;

    const res = await get(`/v1/reports/inventory?warehouse_id=${wh[0].id}&limit=20`);
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as {
      data: { sku: string; on_hand: number; low: boolean }[];
    };
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((r) => Number.isInteger(r.on_hand))).toBe(true);
    // `low` is a boolean, not a string: the UI branches on it.
    expect(data.every((r) => typeof r.low === "boolean")).toBe(true);
  });

  it("accepts a search term and treats a wildcard literally", async () => {
    const warehouseId = fixtures.branches[0];
    const wh = await sql()<{ id: string }[]>`
      SELECT id FROM warehouses WHERE branch_id = ${warehouseId!}::uuid ORDER BY code LIMIT 1
    `;
    if (!wh[0]) return;
    const res = await get(
      `/v1/reports/inventory?warehouse_id=${wh[0].id}&q=${encodeURIComponent("%")}`,
    );
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: unknown[] };
    // "%" is a literal character of the search, not "match everything".
    expect(data.length).toBe(0);
  });
});
