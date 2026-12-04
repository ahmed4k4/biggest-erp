-- =====================================================================
-- 0035 - fix: the online-order number collides on the second order of the day
-- =====================================================================
--
-- ## The defect
--
-- `fn_online_order_number` derived its counter as `count(*) + 1` over today's
-- orders. That is only correct while nothing else writes the table:
--
--   1. Two customers ordering the same day both get `WEB-YYYYMMDD-0002`, because
--      the second call sees the first row and adds one again after the first has
--      already taken the number.
--   2. A row created by the seed (`ON-00001`, written directly for a fixed date)
--      is counted too, so the "first" web order is really the second.
--
-- The customer sees the collision as a failed checkout, and the shop sees two
-- orders it cannot tell apart by number.
--
-- ## The fix
--
-- Read the highest number ALREADY ISSUED FOR TODAY'S PATTERN and add one, instead
-- of counting rows. The prefix is parsed with `split_part`, so a foreign format
-- cannot be mistaken for one of ours, and the number is allocated under the same
-- per-company advisory lock the order itself takes, so two concurrent checkouts
-- serialise. `max(...)` returns 0 when the day has no web orders yet.
--
-- The retry loop is deliberately NOT added: the number is read and inserted in the
-- same transaction while holding the advisory lock, so a concurrent checkout waits
-- instead of colliding.
--
-- ---------------------------------------------------------------------
-- This replaces only `fn_online_order_number(uuid)`; signature and grants are
-- unchanged (it is a plain helper, not a SECURITY DEFINER entry point).
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_online_order_number(p_company uuid)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  v_prefix text := 'WEB-' || to_char(current_date, 'YYYYMMDD') || '-';
  v_next   integer;
BEGIN
  -- Serialise the allocation per tenant for the rest of THIS transaction. The
  -- caller (fn_create_online_order) inserts in the same transaction, so holding
  -- the lock until commit is what makes the read-then-write safe.
  PERFORM pg_advisory_xact_lock(hashtext('online_order_number:' || p_company::text));

  SELECT coalesce(max(split_part(o.order_number, '-', 3)::integer), 0) + 1
    INTO v_next
    FROM online_orders o
   WHERE o.company_id = p_company
     AND o.order_number LIKE v_prefix || '%'
     -- Only a purely numeric tail is ours; anything else is not a number we issued.
     AND split_part(o.order_number, '-', 3) ~ '^[0-9]+$';

  RETURN v_prefix || lpad(v_next::text, 4, '0');
END;
$function$;
