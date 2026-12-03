<!-- updated: 2026-11-30T18:45:00+02:00 -->

# DECISIONS — Phase 4

Full reasoning for each is in `docs/DECISIONS.md` (same numbers). D-01…D-43 belong
to Phases 1–3 and are unchanged.

## This session — rebuild hygiene

- **D-44** — There is no `0012`; the first Phase-4 migration is `0013` — Reason: `0012_*.sql` never existed in the tree, in history, or in any dump; `_migrations` goes 0011→0013 — Revisit: never.
- **D-45** — API tests live at `services/api/tests/`, SQL at `supabase/tests/` — Reason: vitest's `include` already points there; moving would break the runner for no gain — Revisit: if a second service is added.
- **D-46** — BOM prevention: `.gitattributes` + pre-commit hook + `scripts/strip-bom.mjs` — Reason: `9a59138` BOM'd 22 manifests and broke build, test:core and test:api at once (`JSON.parse` rejects U+FEFF) — Revisit: never.

## This session — auth, RBAC, data access

- **D-47** — PIN hashing is **PBKDF2-SHA256, 100 000 iterations** via WebCrypto; bcrypt rows verify and rehash on login — Reason: argon2id cannot run on Workers (CPU cap) and its WASM package diverges under Node/vitest, so the tested path would not be the deployed path; for a 4-digit PIN the lockout + salt is the real control — Revisit: if the service leaves Workers.
  - D-47-a — 100k is the Workers ceiling.
  - D-47-b — legacy bcrypt upgrades at next successful login, best-effort.
  - D-47-c — an unrecognised stored format is rejected, never compared.
- **D-48** — RBAC roles come from the **database**, intersected with the token's roles, per request — Reason: a JWT is a snapshot; a demoted user must lose access on the next request, and a stolen token must not confer roles the user never had — Revisit: never.
- **D-49** — `withSystem` (owner role) is limited to **3 audited pre-tenant sites**: login lookup, refresh-token lookup, attendance insert — Reason: the first two run before a tenant is known; the third needs an FK to `users` that a device cannot see, and the application re-establishes the checks — Revisit: any new site must be added to this list.
- **D-50** — Login lockout: 5 failures per phone per 15 minutes — Reason: the threat is a targeted guess against a known employee, and shops share a NAT so an IP lock punishes a whole branch — Revisit: Phase 6 (per-ASN bucket) for distributed guessing.
- **D-51** — Sync push over 100 entries → `413 BATCH_TOO_LARGE` — Reason: well-formed but too large is exactly what 413 means, and the brief specifies it — Revisit: never.
- **D-52** — Errors are RFC 7807 with a stable `code`, SQLSTATE mapped once — Reason: clients branch on `code`, and a unique violation must be a 409 the UI can show, not a 500 — Revisit: never.
- **D-53** — `X-Idempotency-Key` is **mandatory** on writes, scoped per tenant+subject — Reason: a retried write is the normal case for an offline branch, and an optional key is forgotten exactly when it matters — Revisit: never.
- **D-54** — Simplifed git-flow (ADR-001): `main` releases only, `develop` integration, `archive/*` permanent — Reason: `main` held two unbuildable commits and there was no marker of "last good" but a tag — Revisit: Phase 8, when feature flags make trunk-based viable.
- **D-55** — Migration `0014` adds **device-role** RLS for `sync_outbox`, `device_cursors`, `attendance_events` and `devices` — Reason: every sync table was governed by policies written for humans (`NOT is_device()`), so a device could read its feed but never advance its cursor or punch in — Revisit: Phase 5 adds the equivalents for its tables.

## Phase 5 Part 1 (prompt #6) — summary entries
- **D-60** — Q2 resolved with **Option C**: one SECURITY DEFINER orchestrator per write path (`0016`), JWT-only identity, `EXECUTE` revoked from `PUBLIC` and granted to `authenticated`, ledger still written only by the Phase-3 triggers — Reason: the ledger must stay unwritable by the application role while a sale still posts atomically — Revisit: only if the functions grow business rules (the arithmetic stays in the triggers).
- **D-61** — `fn_post_sale` validates lines/device/scope **before** allocating the invoice number — Reason: `next_invoice_seq` is not rollback-safe, so a rejection after allocation burns the number and the retry collides on `sales_invoice_number_uq` (observed: 6 sync tests) — Revisit: never.
- **D-62** — Home of the **per-IP login limit** (5 attempts / IP / 15 min, checked before the per-phone lockout, which is unchanged) — Reason: D-50's per-phone rule is blind to one source spraying many phones; per-IP is additive, not a replacement, because branches share a NAT — Revisit: Phase 6 (per-ASN bucket).
- **D-63** — A **device** token (`user_id` = a `devices.id`) is not a person: `fn_post_sale` stores `cashier_id = NULL` for it and `fn_create_transfer` stores `requested_by = NULL`, after proving the claim resolves to a user **or** a device **in the tenant**; an unresolvable claim is `NO_TENANT_CONTEXT`, never a foreign-key 500 — Reason: both columns are FKs to `users`, and the sync path legitimately posts on a device's behalf — Revisit: when a device is paired to an operator.
- **D-64** — Test-harness device labels are unique per run (`<label>-<base36 time><random>`); `testKV()` resets between cases — Reason: the invoice number is `<branch>-<device.label>-<seq>` and the test container is long-lived, so a re-used label replayed sequence 1 and collided; and KV-backed per-IP counters outlive an in-memory reset, which made a later file inherit an earlier file's 429 — Revisit: never.
- **D-65** — `supabase/tests/api_rls.sql` grows from 8 to **14 assertions** (blocks 9–14: `SCOPE_VIOLATION` on a foreign branch and a foreign company, `fn_cancel_sale` restoring exactly the sold qty once, a direct ledger `INSERT` still refused, and `prosecdef` / `proacl` / `authenticated` grants for all six orchestrators) — Reason: a SECURITY DEFINER function is only safe if its scope check, its grants and the ledger's own lockdown are all asserted together — Revisit: Phase 5 Part 2 adds one block per new orchestrator.

- **D-66** — The public storefront resolves its tenant from a `storefront_tokens` hash, never from the request body: `fn_resolve_storefront_token` pins the company in a transaction-local GUC and `fn_create_online_order` reads the GUC, while a `company_id` argument can only be *rejected*. — Reason: a public order has no JWT, so something must establish the tenant, and it must not be the caller. — Revisit: the route is rate-limited per token; this is the 4th `withSystem` site and is named for that reason.
- **D-67** — **Security fix:** `change_log_select` now requires `branch_scope` overlap (or owner/sys-admin), not merely the same company. It previously let a DEVICE read every branch of its company; the API's own `WHERE` masked it and `api_rls` block 5 had never had branch-scoped rows to catch it. — Reason: RLS must survive the API being wrong. — Revisit: none; a policy this broad should never be re-widened.
- **D-68** — `requireAnyPermission` admits a role holding ANY of several permissions, because the RBAC matrix is deliberately disjoint (a manager holds `attendance.write_own_branch` without `write_own`; a cashier the reverse). — Reason: gating on either alone silently locked one role out. — Revisit: the row-level rule stays in `fn_correct_attendance`, which can see the row.

- **D-69** — `fn_process_return` owns the entire return contract (window, over-return under `FOR UPDATE`, scope, stock restore, refund total) because `return_documents` has no Phase-3 guards. — Revisit: any change to return rules is a migration, not a trigger.
- **D-70** — `fn_cashbox_report` returns one JSON document; the per-kind counts are read from the breakdown array so they cannot disagree with it. Also fixed: an ACCOUNTANT (empty `branch_ids` by design) is now allowed, per role rather than per branch. — Revisit: none.
- **D-71** — `withSystem` down to **1** call site (the storefront resolver), from 3. Login, refresh-token and attendance lookups are now `SECURITY DEFINER` functions. A test fails if the count rises above 2. — Revisit: any new site needs a D-49 entry.
- **D-72** — A domain raise in one sync entry is reported `REJECTED` in place, not as a 400 for the whole batch. The comment promised this; the code did not do it. — Revisit: none.
- **D-73** — Per-ASN login limit (50 / 15 min), additive to per-IP and per-phone, and inert without a `CF-Connecting-ASN` header. — Revisit: the threshold if a real carrier ever trips it.
