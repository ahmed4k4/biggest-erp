-- =====================================================================
-- 0015 — settings for the Phase 5 write paths (+ one function fix)
-- =====================================================================
--
-- This migration is **settings-only except for one line**: it re-creates
-- `next_invoice_seq` as SECURITY DEFINER. No table is altered, no column added,
-- no policy changed.
--
-- ## Why the function fix is here and not deferred
--
-- Phase 3's D-37 says "the production path uses `next_invoice_seq()`". It cannot:
-- the function is SECURITY INVOKER, it writes `invoice_counters`, and that table
-- has RLS enabled with **no policies** — so `authenticated` is default-denied and
-- every sale insert fails with:
--
--     new row violates row-level security policy for table "invoice_counters"
--
-- The seed sidesteps this by allocating numbers locally (transactions.ts:355);
-- the API has no such luxury, because the number must be monotonic and gapless per
-- device across terminals.
--
-- Making the function SECURITY DEFINER is the narrow fix: it owns its counter
-- table, exactly as a sequence would, and still exposes nothing else. Its callers
-- already have to pass the branch and device they are selling from, and the
-- counter row is keyed by that pair — a caller cannot advance another device's
-- number without knowing its ids, and RLS on `sales` still decides whether the
-- sale itself may be written.
--
-- `SET search_path = public` pins the resolution order: a SECURITY DEFINER function
-- without it is a well-known privilege-escalation vector (a caller could shadow
-- `invoice_counters` with a view in a schema earlier in the path).

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Invoice numbering that works under RLS
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_invoice_seq(p_branch uuid, p_device uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_seq integer;
BEGIN
  INSERT INTO invoice_counters (branch_id, device_id, next_seq)
  VALUES (p_branch, p_device, 2)
  ON CONFLICT (branch_id, device_id) DO NOTHING;

  UPDATE invoice_counters
     SET next_seq = next_seq + 1,
         updated_at = now()
   WHERE branch_id = p_branch AND device_id = p_device
  RETURNING next_seq - 1 INTO v_seq;

  RETURN v_seq;
END;
$function$;

COMMENT ON FUNCTION public.next_invoice_seq(uuid, uuid) IS
  'Allocates the next per-(branch,device) invoice sequence. SECURITY DEFINER because invoice_counters is RLS-protected with no policies; see migration 0015.';

-- `authenticated` needs EXECUTE (it is granted by default to PUBLIC, but be
-- explicit: a future REVOKE on PUBLIC should not silently break sales).
GRANT EXECUTE ON FUNCTION public.next_invoice_seq(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 2. Settings read by the Phase 5 write paths
-- ---------------------------------------------------------------------
INSERT INTO settings_registry
  (key, label_ar, label_en, description_ar, description_en,
   level, value_type, default_value, group_key, sort_order)
VALUES
  (
    'sales.require_customer_for_credit',
    'اشتراط العميل للبيع الآجل',
    'Require a customer for credit sales',
    'عند التفعيل، لا يُقبل بيع آجل بدون تحديد العميل.',
    'When enabled, a credit sale is rejected unless a customer is specified.',
    'FREE', 'boolean', 'false'::jsonb, 'sales', 10
  ),
  (
    'transfers.allow_partial_receive',
    'السماح بالاستلام الجزئي',
    'Allow partial receive',
    'عند التفعيل، يمكن استلام كمية أقل من المُرسل ويبقى التحويل مفتوحاً.',
    'When enabled, receiving fewer units than were shipped keeps the transfer open.',
    'FREE', 'boolean', 'true'::jsonb, 'transfers', 20
  ),
  (
    'transfers.require_receive_pin',
    'اشتراط رقم سري للاستلام',
    'Require a PIN to receive',
    'عند التفعيل، يتطلب استلام التحويل تأكيداً من المسؤول.',
    'When enabled, receiving a transfer requires an approving supervisor.',
    'NEEDS_GRANT', 'boolean', 'false'::jsonb, 'transfers', 30
  )
ON CONFLICT (key) DO NOTHING;

COMMIT;
