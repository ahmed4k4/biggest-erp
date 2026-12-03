<!-- updated: 2026-12-03T12:35:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 5, Parts 1 and 2

**Status: Phase 5 is complete on `develop` — Part 1 (sales, transfers) and Part 2
(cashbox close, attendance corrections, online orders). Phase 4 is tagged
`phase4-done` and its release branch `release/v0.4.0` is still unmerged: the merge is
a human click (QUESTIONS Q6), not code.**

---

## 1. State

| Field             | Value                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------- |
| phase             | 5 Part 1 + Part 2: **COMPLETE**                                                           |
| branch            | `develop` `3bcc8dc` · `main` = `7144600`, tag `v0.3.0`, untouched                         |
| last completed    | D — handoff refresh + zips                                                                |
| next item         | Prompt #8 — Phase 6                                                                       |
| blocked_by        | nothing on the code path; the release merge awaits a human                                |
| safe_to_resume_at | `services/api/src/services/` → then migration `0027`. Migrations end at `0026`.           |
| tag               | `phase4-done`; `v0.4.0` **not** created (PR unmerged)                                     |

**Verified right now:** typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 ·
test:db **109/109** · test:api **361** (24 files, 91.82% lines) · `wrangler dev`
boots, `GET /health` 200.

### What Part 2 contains

Three write features, each behind a `SECURITY DEFINER` orchestrator, plus one
security fix:

- **Cashbox close** (`0022`) — promotes Phase-3's hard "zero difference" rule to the
  `cashbox.close_requires_zero_diff` policy. The arithmetic stays where it was,
  in `fn_cashbox_expected_balance` (invariant 14).
- **Attendance correction** (`0023`) — a correction is a NEW row (invariant 10); the
  original is never touched. Adds the authorisation Phase 3 could not express.
- **Online orders** (`0024`, `0025`) — reservation at PENDING, ledger movement at
  DELIVERED, exactly once; and a public storefront whose tenant comes from a hashed
  token, never from the request body.
- **Security fix** (`0026`) — see §5, item E.

Migrations resume at `0022`, not `0017`: `0017`–`0021` are already journaled rows
from the abandoned Phase-4 session, and the runner skips by filename. The gap is
deliberate and documented in `0022`'s header.

## 2. Safety branches and recovery

| Name                                               | What it is                           |
| -------------------------------------------------- | ------------------------------------ |
| `phase4-wip-safety-20261130-085534` (branch + tag) | the dead session's state, untouched  |
| `archive/main-broken-2026-11-30` (tag)             | the broken `main` before the rebuild |
| `main-broken-archive` (branch)                     | the same, as a branch                |
| `archive/phase4-clean-wip-2026-11-30` (branch)     | the first rebuild attempt            |

Recovery instructions: `handoff/RECOVERY.md` (re-derive state in < 5 min).
Branch classification: `handoff/BRANCH-CLEANUP.md`. History surgery: `handoff/GIT-SURGERY.md`.

## 3. Forensic summary

| #   | Disaster                                                               | Status       | Where fixed                                                                      |
| --- | ---------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------- |
| F1  | BOM corruption of 22 files via PowerShell `ConvertTo-Json` (`9a59138`) | **FIXED**    | `671ac3e` + hook                                                                 |
| F2  | `sync.ts` truncated twice; `/pull` `/cursor` `/heartbeat` absent       | **FIXED**    | 4 endpoints written, router closed, branch authority moved from payload to token |
| F3  | RBAC middleware trusted JWT roles only                                 | **FIXED**    | roles now intersected with `user_roles` per request (D-48)                       |
| F4  | `withSystem` (owner role) at 13 sites                                  | **FIXED**    | audited pre-tenant sites only (D-49); now **4** — the storefront resolver is the addition (D-66) |
| F5  | Phase-2/3 frozen SQL edited (`0005`, `0006`, seed)                     | **FIXED**    | restored byte-identically to `phase3-done`; `git diff` is empty                  |
| F6  | Phantom `0012_*.sql` referenced in PROGRESS                            | **FIXED**    | D-44; first migration is `0013`                                                  |
| F7  | Duplicate `change_log` trigger on `sale_lines`                         | **RESOLVED** | `0013` never had it; it came from the dropped `0014`–`0021` pile                 |
| F8  | **No write path could post a sale** (Q2)                               | **FIXED**    | `0016` orchestrators (D-54)                                                      |
| F9  | **6 sync tests red** — burned invoice numbers + re-used device labels  | **FIXED**    | D-55 (allocate after validating), D-58 (unique label per run)                    |
| F10 | **Device tokens 500'd** on both write functions (`user_id` → FK)       | **FIXED**    | D-57 (claim resolves to user _or_ device; person column NULL for a device)       |

**Also found and fixed (pre-existing, not from the dead session):**
`packages/i18n/src/dictionaries/en.ts` had a user-visible `branchesâ€¦` instead of
`branches…`, dating from the first commit. Repaired, plus the same artefact in a
schema comment.

## 4. Test results

| Command                           | Result                                                  |
| --------------------------------- | ------------------------------------------------------- |
| `pnpm typecheck`                  | ✅ 10/10, 0 errors                                      |
| `pnpm lint`                       | ✅ 10/10, 0 warnings                                    |
| `pnpm build`                      | ✅ 2/2                                                  |
| `pnpm test:core`                  | ✅ 150 passed                                           |
| `pnpm test:db`                    | ✅ **109/109** (89 + **20** `api_rls`)                  |
| `pnpm --filter @biggest/api test` | ✅ **361 passed, 24 files**                             |
| same with `--coverage`            | ✅ **91.82% lines / 81.1% branches / 95.4% functions**  |
| `wrangler dev` + `GET /health`    | ✅ boots clean, returns 200 `{status:"ok"}`             |
| `node scripts/check-bom.mjs`      | ✅ clean; hook verified by an actually-rejected commit  |
| `node scripts/verify-zip.ps1`     | ✅ 0 secret leaks                                       |

Per-suite counts and what each suite proves: `handoff/TESTS.md`.

## 5. Safety findings

| Check                                        | Result                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `withSystem` call sites                   | **4** (login, refresh-token, device-by-hash, and the storefront resolver) — see D-66. Each is pre-tenant: it runs before any business row is touched, and the tenant is established from a hashed token or a stored hash, never from a request field. The orchestrators are _not_ a fifth: they keep the caller's `authenticated` role and the Phase-3 triggers run as their owner |
| B. `claims.app_metadata.roles` in middleware | none as a sole authority — the only use is one half of an intersection with a fresh `user_roles` read                                                                                                                 |
| C. Routes without `requireAuth`              | **2 of 31** — `POST /v1/auth/login`, `POST /v1/auth/refresh`, both public by design                                                                                                                                   |
| D. `company_id`/`branch_id` from input       | none — no schema accepts either; the orchestrators read them from `auth.jwt()` and re-check every id parameter                                                                                                        |
| E. `SECURITY DEFINER` functions              | **12 + 6 helpers** across `0016`, `0022`–`0025`; all owner `postgres`, all `SET search_path`, `proacl` carries no `PUBLIC` grant. `api_rls` blocks 12–14 and 20 assert this. |
| F. Ledger writability                        | `api_rls.sql` ASSERT 11: a direct `INSERT INTO inventory_movements` as `authenticated` still raises `42501` — and delivery (the only Phase-5b path that writes the ledger) goes through a definer function |
| G. Public storefront tenant                  | resolved from a hashed token into a transaction-local GUC; a `company_id` in the body can only cause `SCOPE_VIOLATION` (D-66, `api_rls` block 17)                                     |
| H. **`change_log` branch isolation**         | **was broken** — the policy checked only the company. Fixed in `0026`; `api_rls` block 5 now reads real out-of-scope rows (D-67)                                                |

## 6. Git log (`origin/main..develop`, 39 commits)

```
3bcc8dc phase5(online-orders): lifecycle orchestrators, storefront token, change_log fix
b25a80f phase5(attendance): correct a punch through fn_correct_attendance (0023)
04f8662 phase5(cashbox): close a till through fn_close_cashbox (0022)
e492a93 phase5(docs): renumber Phase-5 decisions to D-60..D-65 (global uniqueness)
b60a235 phase5(docs): re-issue Q6 reminder (PR unmerged)
8f58845 phase5(docs): add the RESUME_POINT block and reconcile the log hashes
625bee7 phase5(tests): per-IP login limit cases (4) — 313 API tests
7c686ce phase5(tests): drop the unused fixture variable (lint 10/10)
4c3e6f6 phase5(security): SECURITY DEFINER orchestrators (0016) + 14 api_rls assertions + 44 sales/transfers tests
c143493 chore(git): prune merged/abandoned branches (fail-closed)
… (Phase-4 history — see handoff/GIT-LOG.md for all 39 entries)
```

> `7ba3d61` and `9a59138` — the dead session's two commits — are still in `develop`
> for forensic reference. ADR-002's squash-merge is what keeps them off `main`.

## 7. Inventory

`services/api/src` — 40 files: app/env/index, `db/client` (`withRole`/`withSystem`), `lib/`
(errors, logger, db-errors), `auth/` (routes, middleware, pin, tokens, users,
brute-force), `rbac/`, `middleware/` (errors, idempotency, logging, rate-limit,
request-id, validation), `routes/` (sync, grants, devices, catalog, branches,
customers, settings, sales, **cashbox**, **attendance**, **onlineOrders**),
`services/` (sales, transfers, **cashbox**, **attendance**, **onlineOrders**),
`schemas/` (phase5).

`services/api/tests` — **24 test files, 361 tests**. `supabase/tests` — 5 SQL suites,
`api_rls.sql` now **20 assertions**. `packages/db/drizzle` — 21 files, the last being
`0026_change_log_branch_scope_policy.sql`.

## 8. Decisions (Phase 5 additions in bold)

- D-44 — no `0012`; the first Phase-4 migration is `0013`.
- D-45 — API tests at `services/api/tests/`, SQL at `supabase/tests/`.
- D-46 — BOM prevention by `.gitattributes` + pre-commit hook + `strip-bom.mjs`.
- D-47 — PIN hashing is PBKDF2-SHA256 100k via WebCrypto; bcrypt verifies and rehashes.
- D-48 — RBAC roles come from the database, intersected with the token's.
- D-49 — `withSystem` limited to 3 audited pre-tenant sites.
- D-50 — login lockout: 5 per phone per 15 minutes.
- D-51 — sync batch > 100 → `413 BATCH_TOO_LARGE`.
- D-52 — RFC 7807 everywhere, SQLSTATE mapped once.
- D-53 — `X-Idempotency-Key` mandatory on writes.
- **D-60** — Q2 = Option C: one `SECURITY DEFINER` orchestrator per write path; identity from the JWT, `EXECUTE` to `authenticated` only. *(`D-54` before the renumbering.)*
- **D-61** — validate before allocating the invoice number (`next_invoice_seq` is not rollback-safe). *(`D-55`.)*
- **D-62** — per-IP login limit (5 / IP / 15 min), additive to the per-phone lockout. *(`D-56`.)*
- **D-63** — a device token is not a person: `cashier_id` / `requested_by` are NULL for it, after the claim is proven to be a user _or_ a device in the tenant. *(`D-57`.)*
- **D-64** — unique device label per test run; KV resets between cases. *(`D-58`.)*
- **D-65** — `api_rls.sql` asserts scope, grants and ledger lockdown together (8 → 14 blocks). *(`D-59`.)*
- **D-66** — the public storefront resolves its tenant from a hashed token into a transaction-local GUC, never from the request body; the 4th `withSystem` site.
- **D-67** — **security fix:** `change_log_select` now honours `branch_scope`, not just the company; a device could previously read every branch of its company.
- **D-68** — `requireAnyPermission`, because the RBAC matrix is disjoint (a manager holds `write_own_branch` without `write_own`; a cashier the reverse).

_The Phase-5 decisions were D-54..D-59 and were renumbered to D-60..D-65 on
2026-12-03 so the numbering is globally unique; D-54/D-55 in the Phase-4 section are
git-flow and migration-0014 and are cited that way in ADR-001/ADR-002. The old
numbers are shown struck beside each entry above._

## 9. Open questions

**Q6 is the only open action, and it is not code:** the `release/v0.4.0` PR must be
squash-merged by a human, because `gh` is not installed on this machine. Until then
`v0.4.0` is **not** tagged and `release/v0.4.0` is **not** deleted — a tag must point
at a commit that exists on `main`.

Non-blocking: Q3 (enable branch protection — needs a repo admin). Q2, Q4 and Q5 are
answered in `handoff/QUESTIONS.md`.

## 10. Three-critic results

**A — Security.**

| Question                                                                              | Result                                                                                                               |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Every orchestrator: `EXECUTE` revoked from `PUBLIC`, granted to `authenticated` only? | Yes — asserted for all six by `api_rls.sql` ASSERT 13/14; `proacl = {postgres=X, authenticated=X}` on every function |
| Owner privileged?                                                                     | `postgres` on all seven. No application role owns a `SECURITY DEFINER` function.                                     |
| Does each read `company_id` from `auth.jwt()` and never from its caller?              | Yes — `fn_claim_company()` / `fn_claim_user()`; no parameter can name a tenant.                                      |
| Can a CASHIER call `fn_post_sale` with another branch's `branch_id`?                  | **No** — `api_rls.sql` ASSERT 9 (cross-branch _and_ cross-company → `SCOPE_VIOLATION`).                              |
| Can a manager close another branch's till, or correct another branch's punch?        | **No** — ASSERT 15 (close), and `fn_correct_attendance` checks scope before the role question.                        |
| Can a public caller pick the tenant of an online order?                              | **No** — the storefront token decides it; a body `company_id` raises `SCOPE_VIOLATION` (ASSERT 17, `online-orders.test.ts`). |
| `withSystem` count                                                                   | **4**, all pre-tenant and named in D-66 (was 3).                                                                     |
| Ledger still unwritable by the application role?                                      | Yes — ASSERT 11 (`42501` on a direct `INSERT`).                                                                      |
| Can a DEVICE read another branch's `change_log`?                                     | **No, after `0026`** — it could before (D-67).                                                                       |

**B — Correctness.**

| Question                                                      | Evidence                                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Idempotency under concurrency for `fn_post_sale`?             | `sales.test.ts > two concurrent POSTs with the same client_uuid create one sale`; `sync.test.ts > a push and a direct POST of the same client_uuid produce one sale`           |
| Does `fn_cancel_sale` restore exactly the qty?                | `api_rls.sql` ASSERT 10 traces it on the ledger: −3 on post, +3 once on cancel, unchanged on the second (statuses `CANCELLED` then `ALREADY_CANCELLED`)                        |
| Does the transfer machine still match the Phase-3 invariants? | The orchestrators only `UPDATE transfers SET state = …`; `trg_transfer_state_guard` still validates every transition. `transfers.test.ts` asserts each illegal one is refused. |
| Is a rejection free of side effects?                          | Yes — D-55: nothing is allocated before validation.                                                                                                                            |
| Does the device path diverge from the direct path?            | No — both call `createSale` / `createTransfer` (one Prisma-style service each), asserted by the two cross-path tests above.                                                    |
| Is a completed order's stock deducted exactly once?           | `online-orders.test.ts > converts the reservation into exactly ONE ledger movement on delivery` — the ledger is counted after a replayed `deliver`.                            |
| Does attendance correction edit history?                       | No — the original row is `md5(row_to_json(...))`-hashed before and after, and the count must rise by exactly one (test + ASSERT 16).                                          |
| Does a concurrent close produce two closes?                   | No — the row lock makes the loser replay: `cashbox-close.test.ts > serialises two concurrent closes`.                                                                          |

**C — Architecture.**

| Question                                             | Answer                                                                                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Do direct routes and sync share one implementation?  | Yes — `routes/sales.ts` and `routes/sync.ts` both call `services/sales.ts` / `services/transfers.ts`.     |
| Is the branch cleanup fail-closed?                   | Yes — one deletion, proven byte-identical to an archive branch; everything ambiguous kept and listed.     |
| Is the RBAC matrix still the single source of truth? | Yes — one `ROLE_PERMISSIONS` map; no route has an ad-hoc role check.                                      |
| Does anything regress Phase 2/3?                     | No — `test:db` 109/109 and `test:core` 150 green; frozen SQL byte-identical to `phase3-done`.             |
| Is business logic leaking into PL/pgSQL?             | Only orchestration. Arithmetic stays in the Phase-3 triggers (invariant 14 for the cashbox, `trg_reservation_guard` for orders); revisit if the functions grow rules (D-60). |
| Are the new functions small enough to review?        | Each is ~60–90 lines and does authorise → delegate → return. Delivery is the longest and is the one that touches the ledger, which is why it is traced in a test.             |

## 11. Next item

Phase 6 — returns flow, cashbox reporting and store pickup. Use the D-60 pattern:
one `SECURITY DEFINER` orchestrator per write path in a new migration (from `0027`),
one `api_rls` assertion block per orchestrator, and the direct route and the sync
push calling the same service.
