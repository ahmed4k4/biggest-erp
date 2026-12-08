/**
 * Row sources for the Excel archive.
 *
 * ## Why a cursor and not `SELECT *`
 *
 * A year of sales is millions of rows. `pg` will happily buffer all of them into the
 * process, which is exactly the failure the streaming writer exists to avoid — so
 * the export pages through the table by `(created_at, id)` and yields one batch at a
 * time. The writer consumes as it goes, and memory stays flat.
 *
 * ## Why the queries are parameterised
 *
 * The window bounds come from configuration and the clock, not from a user, but a
 * report that builds SQL from a value is a report someone will later let a user
 * influence. Every value is a bound parameter.
 */
import type { Pool, PoolClient } from "pg";
import type { Cell } from "./excel.js";
import type { WeekWindow } from "./excel.js";

const BATCH = 2000;

/** A pool-or-client, so the caller decides whether to hold a connection. */
export type Queryable = Pick<Pool | PoolClient, "query">;

/** Yield records in pages of `BATCH`, keyed by an opaque cursor. */
async function* page<T>(
  db: Queryable,
  sql: string,
  params: unknown[],
  map: (row: Record<string, unknown>) => T,
): AsyncGenerator<T> {
  let offset = 0;
  for (;;) {
    const { rows } = await db.query<Record<string, unknown>>(
      `${sql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, BATCH, offset],
    );
    for (const row of rows) yield map(row);
    if (rows.length < BATCH) return;
    offset += BATCH;
  }
}

/** Sales, one row per line, for the window. */
export function salesRows(db: Queryable, window: WeekWindow): AsyncIterable<Record<string, Cell>> {
  return page(
    db,
    `SELECT btrim(s.invoice_number) AS invoice,
            to_char(s.created_at, 'YYYY-MM-DD HH24:MI:SS') AS date,
            btrim(b.code) AS branch,
            coalesce(u.full_name_en, '') AS cashier,
            s.state::text AS state,
            btrim(m.code) AS model,
            m.name_en AS name,
            sz.name_en AS size,
            col.name_en AS colour,
            sl.qty,
            sl.unit_price / 100.0 AS unit_price,
            sl.line_total / 100.0 AS line_total
       FROM sale_lines sl
       JOIN sales s     ON s.id = sl.sale_id
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN users u    ON u.id = s.cashier_id
       LEFT JOIN variants v ON v.id = sl.variant_id
       LEFT JOIN models m   ON m.id = v.model_id
       LEFT JOIN sizes sz   ON sz.id = v.size_id
       LEFT JOIN colors col ON col.id = v.color_id
      WHERE s.created_at >= $1 AND s.created_at < $2
      ORDER BY s.created_at, s.id, sl.id`,
    [window.from, window.to],
    (r) => ({
      invoice: String(r.invoice ?? ""),
      date: String(r.date ?? ""),
      branch: String(r.branch ?? ""),
      cashier: String(r.cashier ?? ""),
      state: String(r.state ?? ""),
      model: String(r.model ?? ""),
      name: String(r.name ?? ""),
      size: String(r.size ?? ""),
      colour: String(r.colour ?? ""),
      qty: Number(r.qty ?? 0),
      unit_price: Number(r.unit_price ?? 0),
      line_total: Number(r.line_total ?? 0),
    }),
  );
}

/**
 * Stock as it stands at the END of the window.
 *
 * Stock is a ledger, so "stock last week" means "sum of movements up to that point".
 * Exporting the current figure would make last week's archive change every time it
 * was re-run — an archive that is not immutable is not an archive.
 */
export function inventoryRows(
  db: Queryable,
  window: WeekWindow,
): AsyncIterable<Record<string, Cell>> {
  return page(
    db,
    `SELECT btrim(m.code) AS model,
            m.name_en AS name,
            btrim(v.sku) AS sku,
            sz.name_en AS size,
            col.name_en AS colour,
            btrim(b.code) AS branch,
            btrim(w.code) AS warehouse,
            coalesce(sum(im.qty), 0)::int AS on_hand
       FROM variants v
       JOIN models m     ON m.id = v.model_id
       JOIN sizes sz     ON sz.id = v.size_id
       JOIN colors col   ON col.id = v.color_id
       LEFT JOIN inventory_movements im ON im.variant_id = v.id AND im.created_at < $1
       LEFT JOIN warehouses w ON w.id = im.warehouse_id
       LEFT JOIN branches b   ON b.id = w.branch_id
      GROUP BY m.code, m.name_en, v.sku, sz.name_en, col.name_en, b.code, w.code
      ORDER BY m.code, sz.name_en, col.name_en, b.code`,
    [window.to],
    (r) => ({
      model: String(r.model ?? ""),
      name: String(r.name ?? ""),
      sku: String(r.sku ?? ""),
      size: String(r.size ?? ""),
      colour: String(r.colour ?? ""),
      branch: String(r.branch ?? ""),
      warehouse: String(r.warehouse ?? ""),
      on_hand: Number(r.on_hand ?? 0),
    }),
  );
}

/** Transfers whose document was created in the window, one row per line. */
export function transferRows(
  db: Queryable,
  window: WeekWindow,
): AsyncIterable<Record<string, Cell>> {
  return page(
    db,
    `SELECT btrim(t.reference) AS reference,
            t.state::text AS state,
            btrim(sw.code) AS from_wh,
            btrim(dw.code) AS to_wh,
            to_char(t.created_at, 'YYYY-MM-DD HH24:MI:SS') AS created,
            btrim(v.sku) AS sku,
            tl.qty_sent,
            tl.qty_received
       FROM transfer_lines tl
       JOIN transfers t ON t.id = tl.transfer_id
       LEFT JOIN warehouses sw ON sw.id = t.source_warehouse_id
       LEFT JOIN warehouses dw ON dw.id = t.destination_warehouse_id
       LEFT JOIN variants v    ON v.id = tl.variant_id
      WHERE t.created_at >= $1 AND t.created_at < $2
      ORDER BY t.created_at, t.id, tl.id`,
    [window.from, window.to],
    (r) => ({
      reference: String(r.reference ?? ""),
      state: String(r.state ?? ""),
      from: String(r.from_wh ?? ""),
      to: String(r.to_wh ?? ""),
      created: String(r.created ?? ""),
      sku: String(r.sku ?? ""),
      qty_sent: Number(r.qty_sent ?? 0),
      qty_received: Number(r.qty_received ?? 0),
    }),
  );
}
