-- Show every policy on the sync tables with its exact predicate, so a failing
-- write can be traced to a specific policy instead of guessed at.
\pset pager off
SELECT
  c.relname                            AS table,
  p.polname                            AS policy,
  p.polcmd                             AS cmd,
  pg_get_expr(p.polqual, p.polrelid)   AS using_expr,
  pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
WHERE c.relname IN ('device_cursors', 'attendance_events', 'change_log')
ORDER BY c.relname, p.polname;
