\set ON_ERROR_STOP on
SELECT id AS co FROM companies WHERE slug='biggest' \gset
SELECT id AS br FROM branches WHERE company_id = :'co' ORDER BY code LIMIT 1 \gset
SELECT id AS dv FROM devices WHERE company_id = :'co' LIMIT 1 \gset
SELECT id AS us FROM users WHERE company_id = :'co' ORDER BY phone LIMIT 1 \gset

-- EXACT Worker order: BEGIN; SET LOCAL ROLE; set_config(..., true)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"app_metadata":{"company_id":"' || :'co' || '","user_id":"' || :'dv' || '","roles":["DEVICE"],"branch_ids":["' || :'br' || '"],"branch_id":"' || :'br' || '","device_id":"' || :'dv' || '"}}', true);
SELECT current_setting('request.jwt.claims', true) AS seen;
INSERT INTO attendance_events (company_id, branch_id, user_id, device_id, kind, status, points,
                               happened_at_device, work_date, client_uuid)
VALUES (:'co'::uuid, :'br'::uuid, :'us'::uuid, :'dv'::uuid, 'IN', 'ON_TIME', 1, now(), '2026-12-22', gen_random_uuid());
SELECT 'INSERT OK' AS result;
ROLLBACK;
