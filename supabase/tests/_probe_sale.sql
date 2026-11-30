-- probe-sale.sql — insert one sale exactly as the service does, then roll back.
--
-- Proves the trigger chain (stock guard → ledger → totals) plus the explicit
-- invoice allocation, with the column set the service writes, BEFORE routes and
-- tests depend on it.
\pset pager off

SELECT c.id AS company, b.id AS branch, b.code AS branch_code, w.id AS warehouse,
       d.id AS device, d.label AS device_label, u.id AS cashier, v.id AS variant
FROM companies c
JOIN branches b ON b.company_id = c.id
JOIN warehouses w ON w.branch_id = b.id
JOIN devices d ON d.company_id = c.id AND d.branch_id = b.id
JOIN users u ON u.company_id = c.id
JOIN variants v ON v.company_id = c.id
WHERE c.slug = 'biggest'
LIMIT 1
\gset

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', :'cashier',
  'app_metadata', json_build_object(
    'company_id', :'company',
    'user_id',    :'cashier',
    'roles', json_build_array('SYS_SUPER_ADMIN'),
    'branch_ids', json_build_array(:'branch'),
    'is_owner', true
  ))::text, true) IS NOT NULL AS claims_set;

\echo '--- allocate invoice number ---'
SELECT next_invoice_seq(:'branch'::uuid, :'device'::uuid) AS seq \gset
\echo invoice-ish seq: :seq for branch :branch_code device :device_label

\echo '--- insert sale header ---'
INSERT INTO sales (
  company_id, branch_id, warehouse_id, device_id, cashier_id, customer_id,
  client_uuid, state, payment_method, paid, sale_discount, tax,
  happened_at_device, happened_at_server, invoice_number, invoice_seq
) VALUES (
  current_company_id(), :'branch'::uuid, :'warehouse'::uuid, :'device'::uuid,
  :'cashier'::uuid, NULL, gen_random_uuid(), 'POSTED', 'CASH', 1000, 0, 0,
  now(), now(),
  :'branch_code' || '-' || :'device_label' || '-' || lpad(:'seq', 6, '0'),
  :'seq'
)
RETURNING id AS sale_id
\gset

\echo '--- insert one line (triggers derive line_total + parent totals) ---'
INSERT INTO sale_lines (company_id, sale_id, variant_id, qty, unit_price, line_discount, line_total)
VALUES (current_company_id(), :'sale_id'::uuid, :'variant'::uuid, 2, 250, 0, 2 * 250 - 0);

\echo '--- resulting sale ---'
SELECT invoice_number, invoice_seq, state, subtotal::text, tax::text, total::text, paid::text
  FROM sales WHERE id = :'sale_id'::uuid;

\echo '--- ledger rows produced by the trigger ---'
SELECT count(*) AS movements FROM inventory_movements
 WHERE source_entity = 'sales' AND source_id = :'sale_id'::uuid;

ROLLBACK;
