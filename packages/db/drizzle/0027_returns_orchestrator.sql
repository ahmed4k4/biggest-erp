-- =====================================================================
-- 0027 — returns orchestrator (Phase 6)
-- =====================================================================
--
-- ## Why nothing here is "re-checking Phase 3"
--
-- Unlike sales, transfers and orders, `return_documents` and `return_lines` have
-- **no Phase-3 guards** — only `updated_at` touching and the change_log trigger.
-- Every business rule for a return is therefore written here and nowhere else, and
-- that raises the bar: this file is the whole contract.
--
-- ## The rules, and why each one is where it is
--
--   1. **The sale must exist in the caller's tenant and be `POSTED`.** A cancelled
--      sale has already had its stock put back by `fn_sale_post_ledger`, so
--      returning it would restore the same units twice.
--   2. **The branch must be in the caller's scope.** Checked before anything is
--      read about the sale, so a caller cannot probe another branch's sale ids.
--   3. **The window is a policy**, `sales.return_window_days` (default 14),
--      measured from `sales.happened_at_device` — the business time, not the row's
--      `created_at`, because a synced sale can arrive days late.
--   4. **`qty_returned <= original_qty - already_returned`**, per sale line. This
--      is the rule that makes over-returning impossible; it is computed inside the
--      transaction under a lock on the sale, so two concurrent partial returns
--      cannot each see the full remaining quantity.
--   5. **Stock is restored to the warehouse the sale came from**, with
--      `reason = 'RETURN'` and the return document as the source.
--   6. **`total_refund` is the sum of what the lines actually refunded**, never a
--      caller-supplied amount.
--
-- ## Idempotency
--
-- `client_uuid` is unique per return document. A replay returns
-- `ALREADY_APPLIED` with the original id and writes nothing.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_return_window_days()            — setting read
--   fn_return_already_returned(uuid)   — per-sale-line quantities already returned
--   fn_process_return(uuid, jsonb, text, uuid) — SECURITY DEFINER -> authenticated
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 0. Policy: the return window
-- ---------------------------------------------------------------------
-- Tenant-scoped lookup, then the registry default. Same shape as the cashbox
-- policy in 0022 for the same reason: a per-tenant `settings_versions` row must
-- beat the default, and another tenant's row must never be consulted.
CREATE OR REPLACE FUNCTION public.fn_return_window_days()
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = public
AS $function$
  SELECT coalesce(
           (SELECT (v.payload #>> '{}')::integer
              FROM settings_versions v
             WHERE v.registry_key = 'sales.return_window_days'
               AND v.company_id = public.fn_claim_company()
               AND v.effective_at <= now()
             ORDER BY v.version DESC
             LIMIT 1),
           (SELECT (r.default_value #>> '{}')::integer
              FROM settings_registry r
             WHERE r.key = 'sales.return_window_days'),
           14)
$function$;

-- ---------------------------------------------------------------------
-- 1. How much of each line has already come back
-- ---------------------------------------------------------------------
-- A view-like helper rather than an inline subquery, because both the validation
-- and the error message need it and they must agree exactly.
CREATE OR REPLACE FUNCTION public.fn_return_already_returned(p_sale_id uuid)
RETURNS TABLE (sale_line_id uuid, returned_qty integer)
LANGUAGE sql
STABLE
SET search_path = public
AS $function$
  SELECT rl.sale_line_id, coalesce(sum(rl.qty), 0)::int
    FROM return_lines rl
    JOIN return_documents rd ON rd.id = rl.return_id
   WHERE rd.sale_id = p_sale_id
   GROUP BY rl.sale_line_id
$function$;

-- ---------------------------------------------------------------------
-- 2. fn_process_return
-- ---------------------------------------------------------------------
-- `p_lines` is `[{"sale_line_id": uuid, "qty": int}, ...]`.
CREATE OR REPLACE FUNCTION public.fn_process_return(
  p_sale_id     uuid,
  p_lines       jsonb,
  p_reason      text,
  p_client_uuid uuid
) RETURNS TABLE (return_id uuid, status text, total_refund bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company   uuid := public.fn_claim_company();
  v_actor     uuid := public.fn_claim_user();
  v_sale      sales%ROWTYPE;
  v_existing  uuid;
  v_doc       uuid;
  v_ref       text;
  v_n         integer;
  v_total     bigint := 0;
  v_window    integer;
  v_line      record;
  v_already   integer;
  v_line_total bigint;
  v_variant   uuid;
BEGIN
  -- (1) identity from the token only.
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- (2) the sale must exist in this tenant. A foreign sale id is reported as
  -- SCOPE_VIOLATION, not NOT_FOUND: the caller has no business learning whether it
  -- exists.
  SELECT * INTO v_sale
    FROM sales s WHERE s.id = p_sale_id AND s.company_id = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (3) and its branch must be in scope.
  IF NOT public.fn_branch_in_scope(v_sale.branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- (4) only a POSTED sale can be returned. A CANCELLED one already had its stock
  -- restored by fn_sale_post_ledger; a DRAFT one never left the shelf.
  IF v_sale.state <> 'POSTED' THEN
    RAISE EXCEPTION 'SALE_NOT_POSTED:%', v_sale.state;
  END IF;

  -- (5) idempotency, before anything is written.
  SELECT rd.id INTO v_existing FROM return_documents rd WHERE rd.client_uuid = p_client_uuid LIMIT 1;
  IF v_existing IS NOT NULL THEN
    SELECT rd.total_refund INTO v_total FROM return_documents rd WHERE rd.id = v_existing;
    RETURN QUERY SELECT v_existing, 'ALREADY_APPLIED'::text, v_total;
    RETURN;
  END IF;

  IF p_reason IS NULL OR length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'RETURN_REASON_REQUIRED';
  END IF;

  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'RETURN_NO_LINES';
  END IF;

  -- (6) the window, measured on business time.
  v_window := public.fn_return_window_days();
  IF v_window > 0 AND v_sale.happened_at_device < now() - make_interval(days => v_window) THEN
    RAISE EXCEPTION 'RETURN_WINDOW_EXPIRED:days %', v_window;
  END IF;

  -- (7) lock the sale, so two concurrent partial returns cannot both read the same
  -- remaining quantity and together exceed it.
  PERFORM 1 FROM sales s WHERE s.id = p_sale_id FOR UPDATE;

  v_ref := 'RET-' || to_char(current_date, 'YYYYMMDD') || '-' ||
           lpad(((SELECT count(*) + 1 FROM return_documents WHERE company_id = v_company
                   AND created_at::date = current_date))::text, 4, '0');

  INSERT INTO return_documents (
    company_id, branch_id, sale_id, reference, total_refund, reason,
    created_by, device_id, client_uuid, happened_at_device, happened_at_server
  ) VALUES (
    v_company, v_sale.branch_id, p_sale_id, v_ref, 0, btrim(p_reason),
    v_actor, v_sale.device_id, p_client_uuid, now(), now()
  ) RETURNING id INTO v_doc;

  -- (8) per line: validate against what is left, insert, and restore stock.
  FOR v_line IN
    SELECT (e ->> 'sale_line_id')::uuid AS sale_line_id,
           (e ->> 'qty')::int           AS qty
      FROM jsonb_array_elements(p_lines) AS e
  LOOP
    IF v_line.qty IS NULL OR v_line.qty <= 0 THEN
      RAISE EXCEPTION 'RETURN_QTY_INVALID';
    END IF;

    SELECT sl.variant_id, sl.qty INTO v_variant, v_n
      FROM sale_lines sl
     WHERE sl.id = v_line.sale_line_id AND sl.sale_id = p_sale_id
       AND sl.company_id = v_company;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RETURN_LINE_NOT_IN_SALE:%', v_line.sale_line_id;
    END IF;

    -- How much of this line has already come back (0 when never returned).
    SELECT coalesce((SELECT returned_qty FROM public.fn_return_already_returned(p_sale_id)
                      WHERE sale_line_id = v_line.sale_line_id), 0)::int
      INTO v_already;

    IF v_line.qty > v_n - v_already THEN
      RAISE EXCEPTION 'RETURN_QTY_EXCEEDS_SOLD:line %:requested %:remaining %',
        v_line.sale_line_id, v_line.qty, (v_n - v_already);
    END IF;

    -- Refund at the price the customer actually paid for this line, pro rata.
    SELECT round(sl.line_total::numeric * v_line.qty / sl.qty)::bigint INTO v_line_total
      FROM sale_lines sl WHERE sl.id = v_line.sale_line_id;

    INSERT INTO return_lines (company_id, return_id, sale_line_id, variant_id, qty, refund_amount)
    VALUES (v_company, v_doc, v_line.sale_line_id, v_variant, v_line.qty, v_line_total);

    v_total := v_total + v_line_total;

    -- Stock back to the shelf it left from. Positive qty: this is stock in.
    INSERT INTO inventory_movements (
      company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id,
      device_id, client_uuid, occurred_at
    ) VALUES (
      v_company, v_sale.warehouse_id, v_variant, v_line.qty, 'RETURN'::inventory_movement_reason,
      'return_documents', v_doc, v_sale.device_id, gen_random_uuid(), now()
    );
  END LOOP;

  UPDATE return_documents SET total_refund = v_total WHERE id = v_doc;

  RETURN QUERY SELECT v_doc, 'APPLIED'::text, v_total;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_process_return(uuid, jsonb, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_process_return(uuid, jsonb, text, uuid) TO authenticated;

-- The registry row is insert-only-if-absent: a tenant may already have changed the
-- default through settings publishing.
INSERT INTO settings_registry
  (key, label_ar, label_en, description_ar, description_en,
   level, value_type, default_value, group_key)
SELECT 'sales.return_window_days',
       'مدة السماح بالإرجاع (أيام)', 'Return window (days)',
       'عدد الأيام بعد البيع التي يُقبل خلالها الإرجاع. 0 يعني بلا حد.',
       'Days after a sale during which a return is accepted. 0 means no limit.',
       'NEEDS_GRANT'::setting_level, 'integer'::setting_value_type, '14'::jsonb, 'sales'
 WHERE NOT EXISTS (SELECT 1 FROM settings_registry WHERE key = 'sales.return_window_days');
