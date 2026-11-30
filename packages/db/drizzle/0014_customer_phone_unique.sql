-- =============================================================================
-- 0014_customer_phone_unique.sql
--
-- Spec §4.11: "الرقم هو المفتاح الطبيعي" — the phone is the customer's natural key.
-- The Phase-2 schema indexed (company_id, phone) but did not make it unique, so a
-- device syncing the same customer twice could create two rows and the upsert in
-- /v1/sync/push had no constraint to land on (found by tests/api/sync.test.ts).
--
-- It is a PARTIAL unique index on purpose. The seed contains three
-- duplicate-format cases (same phone, different `phone_raw`) and they are not
-- errors — they are the data that proves the normalisation rule works. A row is
-- therefore exempt exactly when it is marked as a duplicate of a canonical row:
--
--   canonical customer : duplicate_of IS NULL       -> unique per (company, phone)
--   duplicate twin     : duplicate_of IS NOT NULL   -> exempt, and must point at
--                                                     a real customer
-- =============================================================================
-- A twin must name a real original, and must not name itself.
ALTER TABLE "customers" ADD CONSTRAINT "customers_duplicate_of_self" CHECK (
  "duplicate_of" IS DISTINCT
  FROM
    "id"
);

CREATE UNIQUE INDEX IF NOT EXISTS "customers_company_phone_uq" ON "customers" ("company_id", "phone")
WHERE
  "deleted_at" IS NULL
  AND "duplicate_of" IS NULL;

-- The old non-unique index is now redundant for lookups that the unique index
-- serves; keep it for the CASE where duplicates exist and are searched by phone.
-- (A partial index cannot answer "all twins of this phone".)
