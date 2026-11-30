-- Final discrimination: run the INSERT as the device and capture the EXACT error,
-- with the trigger list temporarily observed one at a time via SAVEPOINTs.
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
  ))::text, true);

\echo '--- can the device see its own user row? (FK check needs it) ---'
SELECT count(*) AS visible_users FROM users WHERE id = 'a1c0a1df-1b0b-4c2d-8f2b-000000000000';

\echo '--- does the device see ANY attendance rows? (double-IN check) ---'
SELECT count(*) AS visible_attendance FROM attendance_events;

ROLLBACK;
