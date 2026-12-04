-- =====================================================================
-- 0034 - fix: invoice number can overflow varchar(40) (Phase 7)
-- =====================================================================
--
-- ## The defect
--
-- `fn_post_sale` builds the invoice number as
--
--     <branch code>-<device label>-<6-digit sequence>
--
-- and `sales.invoice_number` is `varchar(40)`. A device label of 27 characters or
-- more makes the whole string 41+, so the INSERT fails with SQLSTATE `22001`
-- ("value too long for type character varying(40)") - which `asApiError` does not
-- map, so the caller gets a **500** for a well-formed request.
--
-- Found when the test harness started appending a unique suffix to device labels
-- (`rbac-device-principal-1wdrs03u` is 30 chars, giving 41). It is not a test
-- artefact: any tenant with a descriptive device name - "ALX-Front-Counter-02" -
-- hits the same wall in production the moment a second device is registered.
--
-- ## The fix
--
-- Clamp the LABEL, not the sequence. The sequence is the part that must stay
-- unique and readable; the label is decoration. The branch code (<= 8), the two
-- separators and the 6-digit sequence are fixed at 16, leaving 24 for the label.
--
-- A clamp can make two long labels collide, which would then collide on
-- `sales_branch_device_seq_uq` - but only for two *different* devices whose labels
-- share their first 24 characters, and devices are per-branch anyway. The
-- alternative (truncating the sequence) would break the uniqueness of the number
-- itself, which is worse.
--
-- ---------------------------------------------------------------------
-- This replaces only `fn_post_sale`; its signature and grants are unchanged.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_post_sale(
  p_branch_id        uuid,
  p_warehouse_id     uuid,
  p_device_id        uuid,
  p_customer_id      uuid,
  p_lines            jsonb,
  p_sale_discount    numeric,
  p_tax              numeric,
  p_payment_method   text,
  p_paid             numeric,
  p_client_uuid      uuid
) RETURNS TABLE (sale_id uuid, status text, invoice_number text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_actor   uuid := public.fn_claim_user();
  v_sale    uuid;
  v_invoice text;
  v_seq     integer;
  v_code    text;
  v_label   text;
  v_require_customer boolean;
  v_device_user uuid;
BEGIN
  IF v_company IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- A device token carries the device id as `user_id`; it is not a person, so the
  -- sale has no cashier. A *user* token is checked against `users` in the tenant
  -- before it is used, because `sales.cashier_id` is a foreign key.
  SELECT u.id INTO v_device_user
    FROM users u WHERE u.id = v_actor AND u.company_id = v_company;
  IF v_device_user IS NULL
     AND NOT EXISTS (SELECT 1 FROM devices d WHERE d.id = v_actor AND d.company_id = v_company) THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;

  -- Idempotency before any scope probe.
  SELECT s.id, s.invoice_number INTO v_sale, v_invoice
    FROM sales s WHERE s.client_uuid = p_client_uuid LIMIT 1;
  IF v_sale IS NOT NULL THEN
    RETURN QUERY SELECT v_sale, 'ALREADY_APPLIED'::text, v_invoice;
    RETURN;
  END IF;

  IF NOT public.fn_branch_in_scope(p_branch_id) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM branches WHERE id = p_branch_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM warehouses WHERE id = p_warehouse_id
       AND branch_id = p_branch_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM devices WHERE id = p_device_id AND company_id = v_company
  ) THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;

  -- Validate before allocating: `next_invoice_seq` is not rollback-safe, so a
  -- rejected sale must not consume a number (D-61).
  IF jsonb_array_length(coalesce(p_lines, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'SALE_NO_LINES';
  END IF;

  -- The label is clamped so the number always fits `varchar(40)`:
  --   branch code (<=8) + '-' + label (<=24) + '-' + sequence (6) = 40 max.
  -- `left(...,24)` is applied here rather than at display time so the stored value
  -- and the generated value are the same string.
  SELECT b.code, left(d.label, 24) INTO v_code, v_label
    FROM branches b JOIN devices d ON d.id = p_device_id
   WHERE b.id = p_branch_id AND d.company_id = v_company;
  IF v_code IS NULL THEN
    RAISE EXCEPTION 'INVALID_REFERENCE';
  END IF;

  v_seq := public.next_invoice_seq(p_branch_id, p_device_id);
  v_invoice := v_code || '-' || v_label || '-' || lpad(v_seq::text, 6, '0');

  INSERT INTO sales AS s (
    company_id, branch_id, warehouse_id, device_id, cashier_id, customer_id,
    client_uuid, state, payment_method, paid, sale_discount, tax,
    happened_at_device, happened_at_server, invoice_number, invoice_seq
  ) VALUES (
    v_company, p_branch_id, p_warehouse_id, p_device_id, v_device_user, p_customer_id,
    p_client_uuid, 'POSTED', p_payment_method::payment_method,
    p_paid, coalesce(p_sale_discount, 0), coalesce(p_tax, 0),
    now(), now(), v_invoice, v_seq
  )
  RETURNING s.id INTO v_sale;

  IF v_sale IS NULL THEN
    SELECT s.id, s.invoice_number INTO v_sale, v_invoice
      FROM sales s WHERE s.client_uuid = p_client_uuid LIMIT 1;
    RETURN QUERY SELECT v_sale, 'ALREADY_APPLIED'::text, v_invoice;
    RETURN;
  END IF;

  SELECT coalesce(
           (SELECT (v.payload #>> '{}')::boolean FROM settings_versions v
             WHERE v.registry_key = 'sales.require_customer_for_credit'
               AND v.effective_at <= now() ORDER BY v.version DESC LIMIT 1),
           (SELECT (r.default_value #>> '{}')::boolean FROM settings_registry r
             WHERE r.key = 'sales.require_customer_for_credit'),
           false)
    INTO v_require_customer;
  IF v_require_customer AND p_customer_id IS NULL THEN
    RAISE EXCEPTION 'CUSTOMER_REQUIRED_FOR_CREDIT';
  END IF;

  INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
  SELECT v_company,
         v_sale,
         (e ->> 'variant_id')::uuid,
         (e ->> 'qty')::int,
         (e ->> 'unit_price')::numeric,
         coalesce((e ->> 'line_discount')::numeric, 0),
         (e ->> 'qty')::numeric * (e ->> 'unit_price')::numeric
           - coalesce((e ->> 'line_discount')::numeric, 0)
    FROM jsonb_array_elements(p_lines) AS e;

  RETURN QUERY SELECT v_sale, 'APPLIED'::text, v_invoice;
END;
$function$;
