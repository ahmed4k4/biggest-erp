# DATA-MODEL.md — the BIGGEST schema

The authoritative description of every table, why it exists, and which invariant
defends it. The DDL lives in `packages/db/drizzle/*.sql`; the typed surface lives
in `packages/db/src/schema/`. This document is what a reviewer checks them against.

- **Migrations** — `0000` tables → `0001` invariants → `0002` bigint money +
  customers → `0003` auth shim → `0005` RLS → `0006` roles/grants → `0007` FK
  indexes.
- **Money** is `bigint` **piastres** everywhere (D-24).
- **PKs** are `uuid DEFAULT gen_random_uuid()` (D-23).
- **Lifecycle** — every business table carries `created_at`, `updated_at`,
  `deleted_at` (nullable soft delete). Deletes are soft so sync can replay them.
- **Tenancy** — every table except `companies` and the global reference tables
  (`roles`, `settings_registry`) carries `company_id`.

---

## 1. ER diagram

```mermaid
erDiagram
  COMPANIES ||--o{ BRANCHES : has
  COMPANIES ||--o{ WAREHOUSES : has
  COMPANIES ||--o{ USERS : employs
  COMPANIES ||--o{ CUSTOMERS : serves
  COMPANIES ||--o{ CATEGORIES : defines
  COMPANIES ||--o{ COLORS : defines
  COMPANIES ||--o{ SIZES : defines
  COMPANIES ||--o{ MODELS : owns
  COMPANIES ||--o{ CODE_TEMPLATES : versions
  COMPANIES ||--o{ PRICE_LISTS : publishes
  COMPANIES ||--o{ DEVICES : registers

  BRANCHES ||--o{ WAREHOUSES : "branch stock"
  BRANCHES ||--o{ USER_BRANCHES : scopes
  BRANCHES ||--o{ DEVICES : hosts

  USERS ||--o{ USER_ROLES : holds
  USERS ||--o{ USER_BRANCHES : assigned
  USERS ||--o{ PERMISSION_GRANTS : requests
  ROLES ||--o{ USER_ROLES : grants

  CATEGORIES ||--o{ MODELS : groups
  MODELS ||--o{ MODEL_IMAGES : shows
  MODELS ||--o{ VARIANTS : "splits into"
  COLORS ||--o{ VARIANTS : colours
  SIZES ||--o{ VARIANTS : sizes

  CODE_TEMPLATES ||--o{ CODE_TEMPLATE_PARTS : "is made of"
  CODE_TEMPLATES ||--o{ CODE_TEMPLATE_VALUES : "permits"
  CODE_TEMPLATES ||--o{ VARIANTS : "produces sku"
  VARIANTS ||--o{ VARIANT_CODE_LINKS : "printed as"
  VARIANTS ||--o{ PRICE_LIST_ITEMS : priced

  PRICE_LISTS ||--o{ PRICE_LIST_ITEMS : contains

  DEVICES ||--o{ SYNC_OUTBOX : queues
  DEVICES ||--o{ DEVICE_CURSORS : tracks
  COMPANIES ||--o{ CHANGE_LOG : feeds
```

---

## 2. Foundation (tenancy, people, machines)

| Table               | Purpose                                                                                                                                                                               | Key invariants                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `companies`         | The tenant root. Its `id` is the key every RLS policy compares to `auth.jwt()->app_metadata->company_id`. Holds `brand` JSON with the canonical `logoKey = 'brand/logo.webp'` (D-19). | `slug` unique; owner-only update (RLS).                                                                                                                                   |
| `branches`          | Physical stores — CAI-A المعادي, CAI-B مدينة نصر, ALX-A سموحة.                                                                                                                        | `code` is `char(3)` matching `^[A-Z0-9]{3}$`; unique per company.                                                                                                         |
| `warehouses`        | Stock locations: `MAIN`, `ONLINE`, `BRANCH`.                                                                                                                                          | One `MAIN` per company (partial unique index); a `BRANCH` warehouse must name its branch and `MAIN`/`ONLINE` must not (CHECK `warehouses_branch_scope_kind`). §4.4, §4.12 |
| `users`             | Staff, keyed by E.164 phone. `pin_hash` is bcrypt of the 4-digit terminal PIN (D-27); `password_hash` for console login. `is_owner` is the RLS bypass within the company.             | `phone` globally unique (dedupe rule §4.11); phone normalisation happens at the boundary.                                                                                 |
| `roles`             | The seven fixed roles, seeded not editable. `code` is the enum primary key; `rank` orders authority.                                                                                  | Global reference table (no `company_id`).                                                                                                                                 |
| `user_roles`        | Role assignments.                                                                                                                                                                     | `(user_id, role_code)` unique.                                                                                                                                            |
| `user_branches`     | Branch scope — the join RLS reads on every branch-scoped row.                                                                                                                         | `(user_id, branch_id)` unique; both directions indexed.                                                                                                                   |
| `permission_grants` | One-time authorisation for a sensitive action (e.g. a code-template restructure).                                                                                                     | `uses_remaining >= 0`; an APPROVED/USED/EXPIRED grant must name `approved_by` (§4.10).                                                                                    |
| `settings_registry` | Catalogue of every setting key with its `level` (FREE / NEEDS_GRANT / OWNER_ONLY) and JSON schema.                                                                                    | Global table; an `OWNER_ONLY` key can never be downgraded (trigger `trg_guard_setting_level_downgrade`). §4.10                                                            |
| `settings_versions` | Append-only history of setting values, versioned per key per company.                                                                                                                 | `(company_id, registry_key, version)` unique; UPDATE/DELETE refused (§4.10).                                                                                              |
| `devices`           | Machines that sync (branch agent, server agent, browser). `token_hash` is sha256; the token is never stored.                                                                          | `token_hash` unique.                                                                                                                                                      |
| `audit_log`         | Who did what, when.                                                                                                                                                                   | Append-only (trigger).                                                                                                                                                    |
| `sync_outbox`       | Device-side write-ahead queue; keyed by a client-generated `client_id` so a retried push is idempotent.                                                                               | PENDING-first drain index. §5                                                                                                                                             |
| `change_log`        | Authoritative ordered feed devices pull with `seq > last_seq`.                                                                                                                        | `bigint` identity PK; append-only. §5                                                                                                                                     |
| `device_cursors`    | How far each device has consumed the feed.                                                                                                                                            | `device_id` PK.                                                                                                                                                           |

## 3. Catalogue (what the brand sells)

| Table                  | Purpose                                                                                                                                                                                        | Key invariants                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `categories`           | The department tree (self-referencing `parent_id`).                                                                                                                                            | `(company_id, slug)` unique.                                                                                                                 |
| `colors`               | The ten brand colourways. `code` is the two-digit segment used in the product code; `hex` is the swatch.                                                                                       | `code ~ '^[0-9]{2}$'`; `hex ~ '^#[0-9A-Fa-f]{6}$'`; unique per company. §4.7                                                                 |
| `sizes`                | Letter (S…XXL) and numeric (36…44) sizes in one ordered table.                                                                                                                                 | `code` unique per company; `sort_order` unique inside a scale. §4.4                                                                          |
| `models`               | A style, before colour/size split. `code` is the four-digit model segment. Prices are `bigint` piastres.                                                                                       | `(company_id, code)` unique; `code` never reused (§4.8 rule 6). Indexed by category.                                                         |
| `model_images`         | Gallery entries; the DB stores the R2 key, never the bytes.                                                                                                                                    | `(company_id, r2_key)` unique.                                                                                                               |
| `customers`            | The retail customer file (§4.11). `phone` is E.164 (the natural key); `phone_raw` keeps exactly what was typed so the three-format duplicates stay visible; `duplicate_of` marks a known twin. | `(company_id, phone)` indexed; dedupe by normalisation. §4.11                                                                                |
| `variants`             | The sellable unit: model × colour × size. `sku` is the printed code, validated by trigger.                                                                                                     | `(model_id, color_id, size_id)` unique; `sku` unique; **invariants 1 & 2** below.                                                            |
| `code_templates`       | Versioned definitions of the product code. `spec` is the same `TemplateSpec` the engine consumes, so DB and engine cannot disagree.                                                            | One `is_current` per company (**invariant 4**); `spec` frozen once codes are printed (**invariant 5**); `(company_id, version)` unique. §4.8 |
| `code_template_parts`  | The segments of one template version: `kind`, `charset` (A/N/AN), `lengthMin`/`lengthMax`, `pad`, `separatorBefore`.                                                                           | `position` starts at 1 and is unique per template. §4.8                                                                                      |
| `code_template_values` | Permitted values per part position, each with a name and optional swatch. Inactive values stay forever so historical codes parse.                                                              | `(template_id, part_position, code)` unique; **invariant 3** below. §4.8 rule 7                                                              |
| `variant_code_links`   | **Append-only** record of what was physically printed: the raw code and the resolved `part_codes` per position.                                                                                | UPDATE/DELETE refused for every role, including owner (D-26). §4.8 rule 6                                                                    |
| `price_lists`          | Named price books (retail, wholesale, online).                                                                                                                                                 | One default per company (partial unique index).                                                                                              |
| `price_list_items`     | The price of one variant in one list.                                                                                                                                                          | `(price_list_id, variant_id)` unique; `price >= 0`. §4.4, §4.7                                                                               |

---

## 4. The five invariants

Each is enforced by a trigger or partial unique index **and** proven by an
assertion in `supabase/tests/invariants.sql` (run by `pnpm test:db`).

| #   | Rule                                                                                          | Enforcement                                                                      | Test                                                                          |
| --- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | `variants.sku` must equal the code produced by the CURRENT template for (model, colour, size) | `trg_validate_variant_sku` → `fn_validate_variant_sku` / `fn_build_variant_code` | `I1 an sku that does not match … is rejected`, `I1 every seeded sku equals …` |
| 2   | A variants INSERT resolving to a `code_template_value` with `is_active = false` is rejected   | `trg_require_active_value`                                                       | `I2 an INSERT that resolves to an inactive value is rejected`                 |
| 3   | Deactivating a value that appears in any `variant_code_link` is rejected                      | `trg_prevent_value_deactivation` (reads `part_codes`)                            | `I3 deactivating a value that appears in a printed code is rejected`          |
| 4   | Only one `is_current = true` template per company                                             | partial unique index `uq_code_templates_one_current`                             | `I4 a second is_current template … is rejected`                               |
| 5   | Changing `spec` on a template with printed codes is rejected                                  | `trg_guard_template_spec_update`                                                 | `I5 changing the spec of a version with printed codes is rejected`            |

**Why triggers, not generated columns.** `sku` is not a function of the row: it
depends on the _current template's_ spec, another table that changes over time.
Postgres generated columns may only reference columns of the same row, so a
trigger is the only correct mechanism (D-22).

---

## 5. Indexes

Every foreign key is indexed (`0007_fk_indexes.sql`). The spec-implied queries
and the index that serves each:

| Query                                      | Index                                     |
| ------------------------------------------ | ----------------------------------------- |
| models by category                         | `models_company_category_idx`             |
| variants by model                          | `variants_model_idx`                      |
| variant by (model, colour, size)           | `variants_model_color_size_uq`            |
| codes by model + colour + size             | same unique index (leads with all three)  |
| variants by SKU                            | `variants_sku_uq`                         |
| grants by status / expiry                  | `grants_company_status_idx`               |
| pending outbox drain                       | `sync_outbox_pending_idx`                 |
| device pulls `seq > last_seq`              | `change_log_pull_idx`                     |
| customers by phone                         | `customers_company_phone_idx`             |
| "has anything been printed from version N" | `variant_code_links_company_template_idx` |

---

## 6. RLS summary

Every table has `ENABLE` **and** `FORCE ROW LEVEL SECURITY`; there is no policy
that grants access by default. Identity is read only from `auth.jwt()` via the
`current_app_metadata()` helper (D-25).

| Role                                                          | Scope                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| owner                                                         | Full access inside their company.                                                                            |
| `SYS_SUPER_ADMIN`                                             | Cross-company: sees every tenant.                                                                            |
| `SYS_ADMIN`                                                   | Company scope, every row of their company.                                                                   |
| `BRANCH_MANAGER`, `CASHIER`, `WAREHOUSE_KEEPER`, `ACCOUNTANT` | Company scope for catalogue; branch scope for branch data via `user_branches` / `current_branch_ids()`.      |
| `DEVICE`                                                      | Catalogue read; INSERT to `sync_outbox` / `change_log` only; **cannot read** `users` or `permission_grants`. |
| `anon`                                                        | Nothing (0 rows on every table).                                                                             |

`variant_code_links` accepts INSERT only; no role has UPDATE or DELETE
(assertions `RLS f`).

---

## 7. Seed

`pnpm db:seed` (full) / `pnpm db:seed:ci` (5 models, 20 customers). Deterministic:
`mulberry32(20261128)`, ids derived from a hash of `(prefix, seed, counter)`.
Expected row counts for the full seed:

| Table              | Rows                                |
| ------------------ | ----------------------------------- |
| companies          | 1 (BIGGEST)                         |
| branches           | 3                                   |
| warehouses         | 5 (1 MAIN, 1 ONLINE, 3 BRANCH)      |
| users              | 8                                   |
| roles              | 7                                   |
| categories         | 6                                   |
| colors             | 10                                  |
| sizes              | 9                                   |
| models             | 40                                  |
| variants           | 520                                 |
| code_templates     | 2 (v1 printed, v2 current)          |
| variant_code_links | 5                                   |
| customers          | 206 (200 + 3 duplicate-phone pairs) |
| settings_registry  | 12                                  |

---

# Phase 3 — the transactions domain

The physical side of the ERP: stock, money and time. The organising rule is that
**every quantity and every piastre has an explanation in a row**. There is no
mutable "stock level" column and no "total" that is not derived.

```mermaid
erDiagram
  WAREHOUSES ||--o{ INVENTORY_MOVEMENTS : "stores"
  VARIANTS ||--o{ INVENTORY_MOVEMENTS : "moved"
  STOCK_RECEIPTS ||--o{ STOCK_RECEIPT_LINES : contains
  STOCK_RECEIPT_LINES ||--o{ INVENTORY_MOVEMENTS : posts

  TRANSFERS ||--o{ TRANSFER_LINES : contains
  TRANSFERS ||--o{ INVENTORY_MOVEMENTS : "TRANSFER_OUT / TRANSFER_IN"

  SALES ||--o{ SALE_LINES : contains
  SALES ||--o{ INVENTORY_MOVEMENTS : "SALE / CANCEL_SALE"
  SALES ||--o{ RETURN_DOCUMENTS : "returned by"
  RETURN_DOCUMENTS ||--o{ RETURN_LINES : contains
  SALE_LINES ||--o{ RETURN_LINES : "refunded"

  ONLINE_ORDERS ||--o{ ONLINE_ORDER_LINES : contains
  ONLINE_ORDER_LINES ||--o{ ONLINE_ORDER_RESERVATIONS : holds
  ONLINE_ORDER_RESERVATIONS ||--o{ ONLINE_ORDER_RESERVATIONS : releases

  CASHBOXES ||--o{ CASHBOX_SESSIONS : "opened"
  CASHBOX_SESSIONS ||--o{ CASH_MOVEMENTS : records
  CASHBOX_SESSIONS ||--o{ EXPENSES : pays
  SALES ||--o{ CASH_MOVEMENTS : "CASH_SALE"

  USERS ||--o{ ATTENDANCE_EVENTS : punches
  ATTENDANCE_EVENTS ||--o{ ATTENDANCE_EVENTS : corrects

  BRANCHES ||--o{ INVOICE_COUNTERS : numbers
  DEVICES ||--o{ INVOICE_COUNTERS : numbers
```

## 1. The ledger is the stock truth

`inventory_movements` is the single writable source of stock. On-hand is
`SUM(qty)` over `(variant_id, warehouse_id)` — `fn_on_hand()`. A cached level
would be a second truth that could disagree with the first; the materialised view
in §6 is a read optimisation, derived and rebuildable.

| Reason | Sign | Posted by |
| --- | --- | --- |
| `STOCK_RECEIPT` | + | the receipt import |
| `SALE` | − | `trg_sale_lines_post_on_insert`, or `trg_sale_post_ledger` on a POSTED → POSTED path |
| `CANCEL_SALE` | + | `trg_sale_post_ledger` on POSTED → CANCELLED (invariant 3) |
| `RETURN` | + | the return document |
| `TRANSFER_OUT` | − | `trg_transfer_post_ledger` at `IN_TRANSIT` |
| `TRANSFER_IN` | + | `trg_transfer_post_ledger` at `RECEIVED` |
| `ORDER_RESERVE` / `ORDER_RELEASE` | ± | reserved, not moved — see `online_order_reservations` |
| `ADJUSTMENT` / `COUNT` | ± | an explicit correction with a note |

**In transit is in neither warehouse.** At `IN_TRANSIT` the source falls and the
destination is untouched; at `RECEIVED` the destination rises. One place at every
instant — never two, never zero (D-38).

## 2. New tables

| Table | Purpose | FKs (all indexed) | Notable constraints |
| --- | --- | --- | --- |
| `inventory_movements` | APPEND-ONLY stock ledger | company, warehouse, variant, device | `qty <> 0`; `client_uuid` unique; UPDATE/DELETE/TRUNCATE refused |
| `stock_receipts` | goods received from a supplier | company, warehouse, user, device | `(company, reference)` unique; `client_uuid` unique |
| `stock_receipt_lines` | one variant per receipt | company, receipt, variant | `qty > 0`; `unit_cost >= 0` |
| `transfers` | seven-state warehouse transfer | company, source, destination, 3 users, device | distinct warehouses; cancel needs a reason |
| `transfer_lines` | what moves | company, transfer, variant | `0 <= qty_received <= qty_sent`; `qty_sent > 0` |
| `sales` | the invoice | company, branch, warehouse, device, cashier, customer, cancelled_by | `(branch, device, invoice_seq)` unique; `client_uuid` unique; cancelled needs 3 fields |
| `sale_lines` | what was sold | company, sale, variant | `qty > 0`; `line_total = qty*price − discount` |
| `return_documents` | a return or exchange | company, branch, sale, created_by, device, self | `(company, reference)` unique |
| `return_lines` | what came back | company, return, sale_line, variant | `qty > 0` |
| `online_orders` | a web order | company, branch, customer | `(company, order_number)` unique |
| `online_order_lines` | order contents | company, order, variant | `qty > 0`; `line_total = qty*price` |
| `online_order_reservations` | signed availability claim | company, order, line, warehouse, variant, self | `reserved_qty <> 0`; release must name its origin |
| `cashboxes` | a physical drawer | company, branch | `(branch, name)` unique |
| `cashbox_sessions` | one shift | company, cashbox, branch, 2 users | one open session per cashbox (partial unique) |
| `cash_movements` | money in/out of a session | company, session, sale, user, device | `amount > 0`; `(sale_id, kind)` unique |
| `expenses` | an expense paid from the drawer | company, session, user, device | `amount > 0`; note ≥ 3 chars |
| `attendance_events` | APPEND-ONLY punch record | company, branch, user, device, approver, self | both clocks NOT NULL; correction needs reason + approver |
| `invoice_counters` | per-device invoice sequence | branch, device | `(branch, device)` PK |

## 3. The fifteen invariants

| # | Rule | Enforcement | Assertion |
| --- | --- | --- | --- |
| 1 | `inventory_movements` append-only | `trg_inventory_movements_append_only`, `_no_truncate` | I1 (×4) |
| 2 | no DELETE on sales; cancel needs reason/by/at | `trg_sales_no_delete`, `sales_cancel_complete` | I2 (×4) |
| 3 | cancel restores stock per line | `trg_sale_post_ledger` | I3 (×4) |
| 4 | `subtotal = Σ line`, `total = subtotal − disc + tax` | `trg_sale_lines_sync_totals`, `trg_sales_totals_guard`, CHECKs | I4 (×5) |
| 5 | POST never drives stock negative beyond the allowance | `trg_sale_post_stock_guard`, `fn_check_stock_available` | I5 (×6) |
| 6 | `sales.client_uuid` unique; duplicate = silent skip | `trg_sales_client_uuid_idempotent` + unique index | I6 (×2) |
| 7 | seven-state transfer machine | `trg_transfer_state_guard` | I7 (×4) |
| 8 | `qty_received <= qty_sent` | CHECK `transfer_lines_received_lte_sent` | I8 (×3) |
| 9 | cannot leave IN_TRANSIT with nothing received | `trg_transfer_requires_received_line` | I9 (×2) |
| 10 | attendance append-only, both clocks NOT NULL | `trg_attendance_events_append_only`, `_no_truncate`, CHECK | I10 (×4) |
| 11 | correction names a real event, a reason, an approver | `trg_attendance_correction_guard` + CHECK | I11 (×4) |
| 12 | no two INs without an OUT | `trg_attendance_no_double_in` | I12 (×2) |
| 13 | reservation ≤ availability, under a lock | `trg_reservation_guard` | I13 (×4) |
| 14 | cashbox close is exact | `close_cashbox_session()`, `trg_cashbox_close_guard` | I14 (×5) |
| 15 | expenses positive, explained, categorised | CHECKs + enum | I15 (×4) |

## 4. Invoice numbering (D-37)

One counter row per `(branch_id, device_id)` in `invoice_counters`, advanced under
`SELECT ... FOR UPDATE`. A global sequence is forbidden: two offline devices would
collide, and a branch's own numbering would have holes. 10,000 allocations across
three devices produce 10,000 distinct numbers (assertion `D37`).

## 5. Attendance points

`attendance_events.points` is copied from the settings at write time (D-40). The
six buckets come from spec §4.9; the values come from
`attendance.points_in_late`, `…_in_on_time`, `…_out_early`, so an owner can change
the scheme without rewriting a month that has already been reported.

## 6. Future optimisation (not built)

`v_stock_on_hand` as a materialised view over `inventory_movements`, refreshed on
write. Deliberately deferred: with 6,000 ledger rows a `SUM` is instant, and a
stale cache would be a second truth.
