-- Reproduce the device attendance INSERT and print each predicate term.
-- The fixture ids are captured BEFORE SET ROLE (the owner can see them; the
-- device cannot, which is the whole point of RLS).
\pset pager off

SELECT d.id AS dev, d.branch_id AS dev_branch, d.company_id AS dev_company,
       u.id AS test_user
FROM devices d
CROSS JOIN LATERAL (SELECT id FROM users WHERE company_id = d.company_id LIMIT 1) u
ORDER BY d.created_at
LIMIT 1
\gset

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
)::text, true) AS claims_set;

SELECT is_device() AS is_dev,
       current_company_id() AS c_company,
       app_device_branch()  AS c_branch,
       current_device_id()  AS c_device;

SAVEPOINT s;
INSERT INTO attendance_events
  (company_id, branch_id, user_id, device_id, kind, status, points,
   happened_at_device, work_date, client_uuid)
VALUES (
  current_company_id(), app_device_branch(), :'test_user'::uuid, current_device_id(),
  'CHECK_IN', 'ON_TIME', 0, now(), current_date, gen_random_uuid()
);
ROLLBACK TO s;
ROLLBACK;
