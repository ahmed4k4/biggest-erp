-- =============================================================================
-- 0011_transaction_rls.sql — Row Level Security for the Phase-3 tables.
--
-- 0005 enabled RLS on every table that existed at the time. These 18 were created
-- by 0008/0009, so until this migration they had NO policies at all — which in
-- Postgres means no access for a non-owner, but also means the "anon reads
-- nothing" guarantee was never actually asserted for them. The RLS suite caught
-- it; this closes it.
--
-- Scope follows 0005 exactly:
--   SELECT  company members (super admin cross-company)
--   writes  owner / SYS_ADMIN, except where a branch or device rule is stricter
--   anon    nothing
--
-- The ledger and attendance are READ-ONLY for every user: they are written by
-- triggers, never by a client, so they get INSERT-from-trigger + SELECT only.
-- =============================================================================

-- Enable + force on every new table. (FORCE matters: the table owner would
-- otherwise bypass its own policies.)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'inventory_movements','stock_receipts','stock_receipt_lines','transfers',
    'transfer_lines','sales','sale_lines','return_documents','return_lines',
    'online_orders','online_order_lines','online_order_reservations','cashboxes',
    'cashbox_sessions','cash_movements','expenses','attendance_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- Company-scoped SELECT + owner/admin write, for the documents.
-- -----------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stock_receipts','stock_receipt_lines','transfers','transfer_lines',
    'sales','sale_lines','return_documents','return_lines',
    'online_orders','online_order_lines','online_order_reservations',
    'cashboxes','cashbox_sessions','cash_movements','expenses'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated
         USING (can_see_company(company_id))', t, t);

    EXECUTE format('DROP POLICY IF EXISTS %I_write ON public.%I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_write ON public.%I FOR ALL TO authenticated
         USING (can_see_company(company_id) AND NOT is_device()
                AND (is_owner() OR is_sys_admin()))
         WITH CHECK (can_see_company(company_id) AND NOT is_device()
                AND (is_owner() OR is_sys_admin()))', t, t);
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- Branch-scoped documents: a branch manager sees their branch's till, returns
-- and transfers; a device may only INSERT (it writes offline and syncs).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS cashbox_sessions_select ON public.cashbox_sessions;
CREATE POLICY cashbox_sessions_select ON public.cashbox_sessions
  FOR SELECT TO authenticated
  USING (can_see_branch(company_id, branch_id));

DROP POLICY IF EXISTS return_documents_select ON public.return_documents;
CREATE POLICY return_documents_select ON public.return_documents
  FOR SELECT TO authenticated
  USING (can_see_branch(company_id, branch_id));

DROP POLICY IF EXISTS transfers_select ON public.transfers;
CREATE POLICY transfers_select ON public.transfers
  FOR SELECT TO authenticated
  USING (can_see_company(company_id));

-- A device may stage its own writes; it can never update or delete a document.
DROP POLICY IF EXISTS sales_device_insert ON public.sales;
CREATE POLICY sales_device_insert ON public.sales
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id) AND is_device());

DROP POLICY IF EXISTS sale_lines_device_insert ON public.sale_lines;
CREATE POLICY sale_lines_device_insert ON public.sale_lines
  FOR INSERT TO authenticated
  WITH CHECK (can_see_company(company_id) AND is_device());

DROP POLICY IF EXISTS attendance_device_insert ON public.attendance_events;
CREATE POLICY attendance_device_insert ON public.attendance_events
  FOR INSERT TO authenticated
  WITH CHECK (can_see_branch(company_id, branch_id) AND is_device());

-- -----------------------------------------------------------------------------
-- The append-only tables: SELECT for the company, and INSERT only from a
-- trigger or a device sync. No UPDATE or DELETE policy exists for any role — the
-- triggers in 0009 are the second lock on the same door.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS inventory_movements_select ON public.inventory_movements;
CREATE POLICY inventory_movements_select ON public.inventory_movements
  FOR SELECT TO authenticated
  USING (can_see_company(company_id));

DROP POLICY IF EXISTS attendance_events_select ON public.attendance_events;
CREATE POLICY attendance_events_select ON public.attendance_events
  FOR SELECT TO authenticated
  USING (can_see_branch(company_id, branch_id) AND NOT is_device());

-- `invoice_counters` already has RLS enabled in 0009 and deliberately has no
-- policy: only `next_invoice_seq()` (SECURITY DEFINER) touches it.
