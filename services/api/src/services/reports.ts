import { withRole, type Sql } from "../db/client";
import type { Bindings } from "../env";
import type { Claims } from "../db/client";

/**
 * Report reads.
 *
 * Every function here is one `withRole` call around one database function, so the
 * caller's RLS identity decides what comes back. `numeric`/`bigint` arrive from
 * postgres.js as strings (it refuses to lose precision silently), so the money
 * columns are converted here — the admin formats the number, it does not add it up.
 */

type Env = Pick<Bindings, "DATABASE_URL">;

export interface DashboardKpis {
  generated_at: string;
  window_days: number;
  today: { sales: number; gross: number };
  window: { sales: number; gross: number; cancelled: number };
  alerts: { low_stock_in_scope: number; pending_orders: number; confirmed_orders: number };
  customers: number;
  trend: { day: string; gross: number; count: number }[];
}

export interface SaleRow {
  id: string;
  invoice_number: string;
  created_at: string;
  state: string;
  total: number;
  payment_method: string;
  branch_code: string | null;
  cashier_name: string | null;
  line_count: number;
  total_count: number;
}

export interface SaleDetail {
  sale: Record<string, unknown> & {
    id: string;
    invoice_number: string;
    total: number;
    subtotal: number;
    sale_discount: number;
    tax: number;
    paid: number;
    change_due: number;
    state: string;
    payment_method: string;
    created_at: string;
    branch_code: string | null;
    cashier_name: string | null;
    customer_name: string | null;
    customer_phone: string | null;
  };
  lines: {
    id: string;
    variant_id: string;
    qty: number;
    unit_price: number;
    line_discount: number;
    line_total: number;
    model_code: string | null;
    model_name_en: string | null;
    model_name_ar: string | null;
    sku: string | null;
    size_name_en: string | null;
    color_name_en: string | null;
  }[];
  returns: {
    id: string;
    reference: string;
    total_refund: number;
    reason: string;
    created_at: string;
  }[];
}

export interface InventoryRow {
  variant_id: string;
  sku: string;
  model_code: string;
  name_en: string;
  name_ar: string;
  color_name: string;
  color_hex: string;
  size_name: string;
  on_hand: number;
  low: boolean;
}

export async function getDashboard(env: Env, claims: Claims, days: number): Promise<DashboardKpis> {
  const rows = await withRole(
    env,
    claims,
    (sql) => sql<{ data: DashboardKpis }[]>`
      SELECT fn_report_dashboard(${days}) AS data
    `,
  );
  const data = rows[0]?.data;
  if (!data) return emptyDashboard(days);

  // postgres.js hands back bigint/numeric as strings; the UI wants numbers.
  return {
    ...data,
    today: { sales: Number(data.today.sales), gross: Number(data.today.gross) },
    window: {
      sales: Number(data.window.sales),
      gross: Number(data.window.gross),
      cancelled: Number(data.window.cancelled),
    },
    alerts: {
      low_stock_in_scope: Number(data.alerts.low_stock_in_scope),
      pending_orders: Number(data.alerts.pending_orders),
      confirmed_orders: Number(data.alerts.confirmed_orders),
    },
    customers: Number(data.customers),
    trend: data.trend.map((t) => ({ ...t, gross: Number(t.gross), count: Number(t.count) })),
  };
}

/** A dashboard must render even when the tenant has no data at all. */
function emptyDashboard(days: number): DashboardKpis {
  return {
    generated_at: new Date().toISOString(),
    window_days: days,
    today: { sales: 0, gross: 0 },
    window: { sales: 0, gross: 0, cancelled: 0 },
    alerts: { low_stock_in_scope: 0, pending_orders: 0, confirmed_orders: 0 },
    customers: 0,
    trend: [],
  };
}

export async function listSalesReport(
  env: Env,
  claims: Claims,
  query: { state: string | null; limit: number; offset: number },
): Promise<{ data: SaleRow[]; pagination: { limit: number; offset: number; total: number } }> {
  const rows = await withRole(
    env,
    claims,
    (sql) => sql<SaleRow[]>`
      SELECT id, invoice_number, created_at, state, total::text AS total,
             payment_method, branch_code, cashier_name, line_count, total_count
        FROM fn_report_sales(${query.state}, ${query.limit}, ${query.offset})
    `,
  );
  const data = rows.map((r) => ({
    ...r,
    total: Number(r.total),
    line_count: Number(r.line_count),
    total_count: Number(r.total_count),
  }));
  return {
    data,
    pagination: { limit: query.limit, offset: query.offset, total: data[0]?.total_count ?? 0 },
  };
}

export async function getSaleDetail(
  env: Env,
  claims: Claims,
  saleId: string,
): Promise<SaleDetail | null> {
  const rows = await withRole(
    env,
    claims,
    (sql) => sql<{ data: SaleDetail | null }[]>`
      SELECT fn_report_sale_detail(${saleId}::uuid) AS data
    `,
  );
  const data = rows[0]?.data;
  if (!data || !data.sale) return null;

  const sale = data.sale;
  return {
    sale: {
      ...sale,
      subtotal: Number(sale.subtotal),
      sale_discount: Number(sale.sale_discount),
      tax: Number(sale.tax),
      total: Number(sale.total),
      paid: Number(sale.paid),
      change_due: Number(sale.change_due),
    },
    lines: data.lines.map((l) => ({
      ...l,
      qty: Number(l.qty),
      unit_price: Number(l.unit_price),
      line_discount: Number(l.line_discount),
      line_total: Number(l.line_total),
    })),
    returns: data.returns.map((r) => ({ ...r, total_refund: Number(r.total_refund) })),
  };
}

export async function getInventoryReport(
  env: Env,
  claims: Claims,
  warehouseId: string,
  search: string | null,
  limit: number,
): Promise<InventoryRow[]> {
  const rows = await withRole(
    env,
    claims,
    (sql) => sql<InventoryRow[]>`
      SELECT variant_id, sku, model_code, name_en, name_ar, color_name, color_hex,
             size_name, on_hand::text AS on_hand, low
        FROM fn_report_inventory(${warehouseId}::uuid, ${search}, ${limit})
    `,
  );
  return rows.map((r) => ({ ...r, on_hand: Number(r.on_hand) }));
}

/** Re-exported so a future report file does not need to import the client. */
export type { Sql };
