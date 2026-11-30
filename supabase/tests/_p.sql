-- Which attendance_events policies can affect an INSERT?
-- An INSERT evaluates WITH CHECK of INSERT/ALL policies, and -- for a row it
-- returns -- nothing else. This lists every policy so nothing is overlooked.
\pset pager off
SELECT
  p.polname,
  p.polcmd,
  ARRAY(SELECT rolname FROM pg_roles WHERE oid = ANY (p.polroles)) AS applies_to,
  pg_get_expr(p.polqual, p.polrelid)      AS using_expr,
  pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
FROM pg_policy p
WHERE p.polrelid = 'public.attendance_events'::regclass
ORDER BY p.polcmd, p.polname;

-- And the triggers, because a BEFORE trigger can replace the row before RLS
-- is evaluated (RLS runs on the row the trigger produced).
SELECT t.tgname, t.tgtype, p.proname, p.prosecdef AS security_definer
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'public.attendance_events'::regclass AND NOT t.tgisinternal
ORDER BY t.tgtype DESC, t.tgname;
