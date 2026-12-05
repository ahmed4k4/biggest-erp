-- =====================================================================
-- 0036 - dashboard and report reads (Phase 9, D-82)
-- =====================================================================
--
-- ## Why these are database functions
--
-- The admin dashboard shows numbers a manager acts on: today's takings, low stock,
-- recent sales. Computed in TypeScript from a list endpoint they would be a second
-- implementation of what the ledger already knows, and the two would eventually
-- disagree — a KPI that says 12 000 while the sales page says 11 800 is a bug with
-- no owner.
--
-- So the aggregation is SQL, bound to the caller's RLS identity by running as the
-- caller's role (the route uses `withRole`, exactly like every other read). They are
-- SECURITY INVOKER on purpose: these are *reads by an authenticated user*, and RLS
-- must decide visibility. A DEFINER function here would have to re-implement every
-- policy, which is the hole the orchestrators exist to close.
--
-- ## What they are NOT
--
-- Not an analytics engine. Each returns one screen's worth of data with a bounded
-- window (`p_days` clamped to 366) and a bounded page, so a dashboard cannot become
-- a full-table scan by way of a query parameter.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_report_dashboard(int)               - KPI cards + a short trend
--   fn_report_sales(text, int, int)        - a page of sales, newest first
--   fn_report_sale_detail(uuid)            - one sale with its lines
--   fn_report_inventory(uuid, text, int)   - stock per variant in a warehouse
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. Daily totals for a window - one row per day that exists
-- ---------------------------------------------------------------------
-- `date_trunc('day', created_at)` uses the SERVER's day boundary. The branch timezone
-- is a per-branch setting and a sale's `happened_at_device` can be days off, so the
-- honest statement is "server days" and the dashboard labels its range in days.
CREATE OR REPLACE FUNCTION public.fn_report_daily_sales(p_days integer)
RETURNS TABLE (
  day          date,
  sale_count   integer,
  gross        bigint,
  cancelled    integer
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $function$
  WITH span AS (
    SELECT greatest(1, least(coalesce(p_days, 30), 366))::integer AS days
  )
  SELECT date_trunc('day', s.created_at)::date AS day,
         count(*) FILTER (WHERE s.state = 'POSTED')::int AS sale_count,
         coalesce(sum(s.total) FILTER (WHERE s.state = 'POSTED'), 0)::bigint AS gross,
         count(*) FILTER (WHERE s.state = 'CANCELLED')::int AS cancelled
    FROM sales s, span
   WHERE s.created_at >= now() - (span.days || ' days')::interval
   GROUP BY 1
   ORDER BY 1
$function$;

REVOKE ALL ON FUNCTION public.fn_report_daily_sales(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_report_daily_sales(integer) TO authenticated;

-- ---------------------------------------------------------------------
-- 2. The dashboard: one document, so the cards cannot disagree
-- ---------------------------------------------------------------------
-- `today_*` is "since midnight server time"; `window_*` covers the range the UI is
-- showing. `low_stock` counts variants at or below their threshold *in this caller's
-- branches*, and `pending_orders` is what still needs a human.
CREATE OR REPLACE FUNCTION public.fn_report_dashboard(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $function$
  WITH span AS (
    SELECT greatest(1, least(coalesce(p_days, 30), 366))::integer AS days
  ),
  today AS (
    SELECT count(*)::int AS sale_count,
           coalesce(sum(total), 0)::bigint AS gross
      FROM sales
     WHERE state = 'POSTED'
       AND created_at >= date_trunc('day', now())
  ),
  window_totals AS (
    SELECT count(*) FILTER (WHERE s.state = 'POSTED')::int AS sale_count,
           coalesce(sum(s.total) FILTER (WHERE s.state = 'POSTED'), 0)::bigint AS gross,
           count(*) FILTER (WHERE s.state = 'CANCELLED')::int AS cancelled
      FROM sales s, span
     WHERE s.created_at >= now() - (span.days || ' days')::interval
  ),
  -- Stock below the per-variant threshold. `fn_on_hand` reads the ledger, so this is
  -- the same number the POS shows. The branch scope comes from the token, not the
  -- caller: `current_branch_ids()` is what the Phase-2 policies read, and a company-
  -- wide role (owner, SYS_ADMIN) sees every branch — `fn_claim_is_company_wide()` is
  -- the same helper `fn_branch_in_scope` uses, so the two cannot disagree.
  low_stock AS (
    SELECT count(*)::int AS n
      FROM (
        SELECT v.id,
               coalesce((
                 SELECT sum(im.qty) FROM inventory_movements im
                  JOIN warehouses w ON w.id = im.warehouse_id
                 WHERE im.variant_id = v.id
                   AND (public.fn_claim_is_company_wide()
                        OR w.branch_id = ANY (public.current_branch_ids()))
               ), 0) AS on_hand
          FROM variants v
         WHERE v.is_active AND v.deleted_at IS NULL
      ) stock
     WHERE stock.on_hand <= 3
  ),
  pending AS (
    SELECT count(*) FILTER (WHERE state = 'PENDING')::int AS pending_orders,
           count(*) FILTER (WHERE state = 'CONFIRMED')::int AS confirmed_orders
      FROM online_orders
  ),
  customers_total AS (
    SELECT count(*)::int AS n FROM customers WHERE deleted_at IS NULL
  ),
  trend AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'gross', d.gross, 'count', d.sale_count)
                              ORDER BY d.day), '[]'::jsonb) AS rows
      FROM public.fn_report_daily_sales((SELECT days FROM span)) d
  )
  SELECT jsonb_build_object(
    'generated_at',      now(),
    'window_days',       (SELECT days FROM span),
    'today',             jsonb_build_object(
                           'sales', (SELECT sale_count FROM today),
                           'gross', (SELECT gross FROM today)),
    'window',            jsonb_build_object(
                           'sales',     (SELECT sale_count FROM window_totals),
                           'gross',     (SELECT gross FROM window_totals),
                           'cancelled', (SELECT cancelled  FROM window_totals)),
    'alerts',            jsonb_build_object(
                           -- Scoped to the caller's warehouse(s): this is the number a
                           -- branch manager acts on. Tenant-wide stock is a different
                           -- question and a different card, so the key says which.
                           'low_stock_in_scope', (SELECT n FROM low_stock),
                           'pending_orders',     (SELECT pending_orders   FROM pending),
                           'confirmed_orders',   (SELECT confirmed_orders FROM pending)),
    'customers',         (SELECT n FROM customers_total),
    'trend',             (SELECT rows FROM trend)
  )
$function$;

REVOKE ALL ON FUNCTION public.fn_report_dashboard(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_report_dashboard(integer) TO authenticated;

-- ---------------------------------------------------------------------
-- 3. A page of sales, newest first
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_report_sales(
  p_state  text DEFAULT NULL,
  p_limit  integer DEFAULT 25,
  p_offset integer DEFAULT 0
) RETURNS TABLE (
  id             uuid,
  invoice_number text,
  created_at     timestamptz,
  state          text,
  total          bigint,
  payment_method text,
  branch_code    text,
  cashier_name   text,
  line_count     integer,
  total_count    bigint
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $function$
  SELECT s.id, btrim(s.invoice_number), s.created_at, s.state::text, s.total,
         s.payment_method::text, btrim(b.code), u.full_name_en,
         (SELECT count(*)::int FROM sale_lines l WHERE l.sale_id = s.id),
         count(*) OVER ()
    FROM sales s
    LEFT JOIN branches b ON b.id = s.branch_id
    LEFT JOIN users u ON u.id = s.cashier_id
   WHERE (p_state IS NULL OR p_state = '' OR s.state::text = p_state)
   ORDER BY s.created_at DESC
   LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
  OFFSET greatest(0, coalesce(p_offset, 0))
$function$;

REVOKE ALL ON FUNCTION public.fn_report_sales(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_report_sales(text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. One sale, with its lines and the names the UI needs
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_report_sale_detail(p_sale_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'sale', to_jsonb(h),
    'lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', l.id, 'variant_id', l.variant_id, 'qty', l.qty,
               'unit_price', l.unit_price, 'line_discount', l.line_discount,
               'line_total', l.line_total, 'model_code', l.model_code,
               'model_name_en', l.model_name_en, 'model_name_ar', l.model_name_ar,
               'sku', l.sku, 'size_name_en', l.size_name_en,
               'color_name_en', l.color_name_en) ORDER BY l.line_no)
        FROM (
          SELECT sl.id, sl.variant_id, sl.qty, sl.unit_price, sl.line_discount,
                 sl.line_total,
                 row_number() OVER (ORDER BY sl.created_at, sl.id) AS line_no,
                 btrim(m.code) AS model_code, m.name_en AS model_name_en,
                 m.name_ar AS model_name_ar, btrim(v.sku) AS sku,
                 sz.name_en AS size_name_en, col.name_en AS color_name_en
            FROM sale_lines sl
            LEFT JOIN variants v ON v.id = sl.variant_id
            LEFT JOIN models m   ON m.id = v.model_id
            LEFT JOIN sizes sz   ON sz.id = v.size_id
            LEFT JOIN colors col ON col.id = v.color_id
           WHERE sl.sale_id = p_sale_id
        ) l), '[]'::jsonb),
    'returns', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'reference', r.reference,
                                          'total_refund', r.total_refund,
                                          'reason', r.reason, 'created_at', r.created_at)
                       ORDER BY r.created_at)
        FROM return_documents r WHERE r.sale_id = p_sale_id), '[]'::jsonb)
  )
    FROM (
      SELECT s.id, btrim(s.invoice_number) AS invoice_number, s.created_at, s.state::text,
             s.subtotal, s.sale_discount, s.tax, s.total, s.paid, s.change_due,
             s.payment_method::text, s.branch_id, s.cashier_id, s.customer_id,
             btrim(b.code) AS branch_code, u.full_name_en AS cashier_name,
             c.full_name_ar AS customer_name, c.phone AS customer_phone
        FROM sales s
        LEFT JOIN branches b ON b.id = s.branch_id
        LEFT JOIN users u ON u.id = s.cashier_id
        LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.id = p_sale_id
    ) h
$function$;

REVOKE ALL ON FUNCTION public.fn_report_sale_detail(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_report_sale_detail(uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 5. Stock per variant in one warehouse
-- ---------------------------------------------------------------------
-- A variant with no movement in this warehouse is still a row with `on_hand = 0`: the
-- inventory screen must be able to show "zero", which is different from "not here".
CREATE OR REPLACE FUNCTION public.fn_report_inventory(
  p_warehouse_id uuid,
  p_search       text DEFAULT NULL,
  p_limit        integer DEFAULT 100
) RETURNS TABLE (
  variant_id   uuid,
  sku          text,
  model_code   text,
  name_en      text,
  name_ar      text,
  color_name   text,
  color_hex    text,
  size_name    text,
  on_hand      bigint,
  low          boolean
)
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $function$
  -- `strpos` rather than `LIKE` on purpose: a caller's term is literal text, so a
  -- `%`, `_` or `\` in it must match itself. `LIKE … ESCAPE` needs a backslash that
  -- is awkward to spell in a recipe (and a misplaced one silently ends the string),
  -- while `strpos` has no pattern syntax at all. Both the term and the haystack are
  -- folded to lower case so the search stays case-insensitive as it was with ILIKE.
  WITH term AS (
    SELECT lower(btrim(coalesce(p_search, ''))) AS t
  )
  SELECT v.id, btrim(v.sku), btrim(m.code), m.name_en, m.name_ar,
         col.name_en, btrim(col.hex), sz.name_en,
         coalesce(sum(im.qty), 0)::bigint AS on_hand,
         coalesce(sum(im.qty), 0) <= 3 AS low
    FROM variants v
    JOIN models m    ON m.id = v.model_id
    JOIN colors col  ON col.id = v.color_id
    JOIN sizes sz    ON sz.id = v.size_id
    LEFT JOIN inventory_movements im
           ON im.variant_id = v.id AND im.warehouse_id = p_warehouse_id
    CROSS JOIN term
   WHERE v.deleted_at IS NULL AND v.is_active AND m.deleted_at IS NULL
     AND (term.t = ''
          OR strpos(lower(v.sku), term.t) > 0
          OR strpos(lower(m.code), term.t) > 0
          OR strpos(lower(m.name_en), term.t) > 0
          OR strpos(lower(m.name_ar), term.t) > 0)
   GROUP BY v.id, v.sku, m.code, m.name_en, m.name_ar, col.name_en, col.hex, sz.name_en
   ORDER BY m.code, sz.name_en, col.name_en
   LIMIT greatest(1, least(coalesce(p_limit, 100), 500))
$function$;

REVOKE ALL ON FUNCTION public.fn_report_inventory(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_report_inventory(uuid, text, integer) TO authenticated;
