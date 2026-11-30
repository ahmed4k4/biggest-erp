-- Reproduce the exact sync test failure: a device pushing an attendance punch.
-- Captures fixture ids BEFORE SET ROLE, then mirrors the Worker's transaction:
--   SET LOCAL ROLE authenticated; set_config('request.jwt.claims', ..., true);
-- Then inserts with the same values sync.test.ts uses, and prints each predicate
-- term that the policy checks, so the failing term is named rather than guessed.
\pset pager off

SELECT d.id AS dev, d.branch_id AS dev_branch, d.company_id AS dev_company
FROM devices d
ORDER BY d.created_at DESC
LIMIT 1
\gset

SELECT u.id AS cashier
FROM users u
JOIN user_roles ur ON ur.user_id = u.id
WHERE u.company_id = :'dev_company'::uuid AND ur.role_code = 'CASHIER'
LIMIT 1
\gset

\echo '--- fixture ---'
SELECT :'dev'::uuid AS device, :'dev_branch'::uuid AS device_branch, :'cashier'::uuid AS cashier;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'dev',
  'app_metadata', json_build_object(
    'company_id', :'dev_company',
    'user_id',    :'dev',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array(:'dev_branch'),
    'branch_id',  :'dev_branch',
    'device_id',  :'dev'
  )
)::text, true);

\echo '--- predicate terms ---'
SELECT
  is_device()                                   AS t1_is_device,
  current_company_id() = :'dev_company'::uuid    AS t2_company_matches,
  app_device_branch() = :'dev_branch'::uuid      AS t3_branch_matches,
  current_device_id() = :'dev'::uuid             AS t4_device_matches;

\echo '--- the insert the API performs ---'
SAVEPOINT s;
INSERT INTO attendance_events
  (company_id, branch_id, user_id, device_id, kind, status, points,
   happened_at_device, work_date, client_uuid)
VALUES (
  current_company_id(), app_device_branch(), :'cashier'::uuid, current_device_id(),
  'IN', 'ON_TIME', 1, now(), '2026-12-15', gen_random_uuid()
);
ROLLBACK TO s;
ROLLBACK;
