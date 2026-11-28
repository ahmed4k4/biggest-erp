-- =============================================================================
-- 0010_transaction_fk_indexes.sql
--
-- The data-critic query from the Phase-3 review gate found 19 foreign keys with
-- no supporting index. Each one below exists because a real query or a real
-- cascade walks it:
--
--   *_device_id       -- "what did this terminal write?" (audit, and the nightly
--                        reconciliation of one device's outbox)
--   *_created_by /    -- "who opened / approved / cancelled this?" (the audit
--   *_approved_by /      screen and the staff report)
--   *_by
--   settings *_grant_id -- "which grant authorised this change?" (spec 4.10)
--   return_documents.is_exchange_of -- "is this return half of an exchange?"
--   online_order_reservations.order_line_id -- the release lookup
--
-- A negative list is not an index; these are plain, one-column indexes.
-- =============================================================================
CREATE INDEX IF NOT EXISTS "inv_mov_device_idx" ON "inventory_movements" ("device_id");

CREATE INDEX IF NOT EXISTS "stock_receipts_created_by_idx" ON "stock_receipts" ("created_by");

CREATE INDEX IF NOT EXISTS "stock_receipts_device_idx" ON "stock_receipts" ("device_id");

CREATE INDEX IF NOT EXISTS "transfers_requested_by_idx" ON "transfers" ("requested_by");

CREATE INDEX IF NOT EXISTS "transfers_approved_by_idx" ON "transfers" ("approved_by");

CREATE INDEX IF NOT EXISTS "transfers_received_by_idx" ON "transfers" ("received_by");

CREATE INDEX IF NOT EXISTS "transfers_device_idx" ON "transfers" ("device_id");

CREATE INDEX IF NOT EXISTS "return_documents_created_by_idx" ON "return_documents" ("created_by");

CREATE INDEX IF NOT EXISTS "return_documents_device_idx" ON "return_documents" ("device_id");

CREATE INDEX IF NOT EXISTS "return_documents_exchange_idx" ON "return_documents" ("is_exchange_of");

CREATE INDEX IF NOT EXISTS "sales_cancelled_by_idx" ON "sales" ("cancelled_by");

CREATE INDEX IF NOT EXISTS "sales_device_idx" ON "sales" ("device_id");

CREATE INDEX IF NOT EXISTS "oor_order_line_idx" ON "online_order_reservations" ("order_line_id");

CREATE INDEX IF NOT EXISTS "cash_movements_created_by_idx" ON "cash_movements" ("created_by");

CREATE INDEX IF NOT EXISTS "cash_movements_device_idx" ON "cash_movements" ("device_id");

CREATE INDEX IF NOT EXISTS "cashbox_sessions_opened_by_idx" ON "cashbox_sessions" ("opened_by");

CREATE INDEX IF NOT EXISTS "cashbox_sessions_closed_by_idx" ON "cashbox_sessions" ("closed_by");

CREATE INDEX IF NOT EXISTS "expenses_created_by_idx" ON "expenses" ("created_by");

CREATE INDEX IF NOT EXISTS "expenses_device_idx" ON "expenses" ("device_id");

CREATE INDEX IF NOT EXISTS "attendance_events_approved_by_idx" ON "attendance_events" ("approved_by");
