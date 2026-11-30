-- Diagnose the attendance INSERT policy for a device by impersonating exactly
-- what the Worker does: SET LOCAL ROLE authenticated + the claims JSON.
-- Prints each predicate term so the failing one is identified, not guessed.
\pset pager off

BEGIN;

SET LOCAL ROLE authenticated;

-- Shape mirrors app_metadata in a device token (see auth/middleware + sync push).
SELECT set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', '00000000-0000-0000-0000-000000000001',
    'app_metadata', json_build_object(
      'company_id', (SELECT id FROM companies ORDER BY created_at LIMIT 1),
      'user_id',    (SELECT id FROM devices ORDER BY created_at LIMIT 1),
      'roles', json_build_array('DEVICE'),
      'branch_ids', json_build_array((SELECT branch_id FROM devices ORDER BY created_at LIMIT 1)),
      'branch_id',  (SELECT branch_id FROM devices ORDER BY created_at LIMIT 1),
      'device_id',  (SELECT id FROM devices ORDER BY created_at LIMIT 1)
    )
  )::text,
  true
);

SELECT
  current_company_id()                             AS company_id_from_claims,
  app_device_branch()                              AS device_branch,
  current_device_id()                              AS device_id_helper,
  is_device()                                      AS is_dev;

ROLLBACK;
