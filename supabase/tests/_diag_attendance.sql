-- Why does a device INSERT into attendance_events violate RLS?
-- Prints every policy with cmd/roles/predicates, plus whether RLS is forced.
\pset pager off
SELECT
  p.polname                                   AS policy,
  p.polcmd                                    AS cmd,
  ARRAY(SELECT rolname FROM pg_roles WHERE oid = ANY(p.polroles)) AS roles,
  pg_get_expr(p.polqual, p.polrelid)          AS using_expr,
  pg_get_expr(p.polwithcheck, p.polrelid)     AS check_expr
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
WHERE c.relname = 'attendance_events'
ORDER BY p.polname;

SELECT relrowsecurity AS rls_enabled, relforcerowsecurity AS rls_forced
FROM pg_class WHERE relname = 'attendance_events';

SELECT rolname, rolsuper, rolbypassrls
FROM pg_roles WHERE rolname IN ('authenticated', 'postgres');
