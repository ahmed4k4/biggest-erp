-- Exact reproduction of the failing API insert, using the ids the test just used.
\pset pager off
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', 'c06a2020-3c10-452e-9227-bbb637b36f96',
  'app_metadata', json_build_object(
    'company_id', '929c219b-ff99-4fa2-a64d-4b9c6f7b52a2',
    'user_id',    'c06a2020-3c10-452e-9227-bbb637b36f96',
    'roles', json_build_array('DEVICE'),
    'branch_ids', json_build_array('ceb59317-7ef4-4096-b258-bd2b236c5504'),
    'branch_id',  'ceb59317-7ef4-4096-b258-bd2b236c5504',
    'device_id',  'c06a2020-3c10-452e-9227-bbb637b36f96'
  ))::text, true) AS claims;

SELECT is_device() AS t1,
       current_company_id() = '929c219b-ff99-4fa2-a64d-4b9c6f7b52a2'::uuid AS t2,
       app_device_branch() = 'ceb59317-7ef4-4096-b258-bd2b236c5504'::uuid AS t3,
       current_device_id() = 'c06a2020-3c10-452e-9227-bbb637b36f96'::uuid AS t4,
       app_device_branch() AS br, current_device_id() AS did;

SAVEPOINT s;
INSERT INTO attendance_events
  (company_id, branch_id, user_id, device_id, kind, status, points,
   happened_at_device, work_date, client_uuid)
VALUES (current_company_id(), app_device_branch(), '85ba2d75-eddf-4877-ac08-f0ae4aa35c2d'::uuid,
        current_device_id(), 'IN', 'ON_TIME', 1, now(), '2031-02-01', gen_random_uuid());
ROLLBACK TO s;
ROLLBACK;
