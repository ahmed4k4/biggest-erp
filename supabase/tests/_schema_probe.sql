-- schema-probe.sql — print the exact columns of the tables the sales/transfer
-- services touch, so the TypeScript is written against reality.
\pset pager off
SELECT table_name, string_agg(column_name || ':' || data_type, ', ' ORDER BY ordinal_position) AS columns
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('sales', 'sale_lines', 'transfers', 'transfer_lines',
                     'inventory_movements', 'settings', 'settings_registry')
GROUP BY table_name
ORDER BY table_name;
