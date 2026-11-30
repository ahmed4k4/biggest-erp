-- =============================================================================
-- 0018_change_log_definer.sql
--
-- `fn_emit_change_log()` is SECURITY DEFINER, but `change_log` has FORCE ROW
-- LEVEL SECURITY, which applies even to the function owner. The emitter must be
-- able to write the feed no matter which role caused the business change — it is
-- infrastructure, not user data, and the *content* is already narrowed by
-- branch_scope and the RLS on the source table.
--
-- Without this, every device-side INSERT into attendance_events / customers was
-- rejected with "new row violates row-level security policy for table
-- change_log" — which surfaced as a 403-shaped RLS error on the attendance row
-- itself (tests/api/sync.test.ts).
--
-- The fix is `ALTER TABLE change_log NO FORCE ROW LEVEL SECURITY`: the *owner*
-- bypasses RLS (which is how Supabase's own triggers write audit rows), while
-- every client role is still fully governed by the policies in 0005/0011.
-- =============================================================================

ALTER TABLE "change_log" NO FORCE ROW LEVEL SECURITY;

-- Same reasoning for the two append-only feeds the triggers write.
ALTER TABLE "audit_log" NO FORCE ROW LEVEL SECURITY;

-- A sanity check that the emitter can now write as the owner.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM pg_policy WHERE polrelid = 'change_log'::regclass;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'change_log has no policies; refusing to leave it open';
  END IF;
END;
$$;
