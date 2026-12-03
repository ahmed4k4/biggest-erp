<!-- updated: 2026-12-03T15:55:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 6

**Status: Phase 6 is complete on `develop`. `v0.4.0` was released this session
(`main` = `0c705b7`). `release/v0.5.0` is cut and awaiting a human squash-merge —
QUESTIONS Q7.**

---

## 1. State

| Field             | Value                                                                         |
| ----------------- | ----------------------------------------------------------------------------- |
| phase             | 6 — returns / cashbox report / pickup / security debt: **COMPLETE**            |
| branch            | `develop` `697cfa7` · `main` = `0c705b7` = tag **`v0.4.0`**                    |
| last completed    | C — handoff refresh + zips                                                    |
| next item         | Prompt #9 — Phase 7 (The Storefront)                                          |
| blocked_by        | nothing on the code path; the `v0.5.0` merge awaits a human                   |
| safe_to_resume_at | `services/api/src/services/` → then migration `0033`. Migrations end at `0032`. |
| tag               | `v0.4.0` on `main`; `v0.5.0` **not** created (PR unmerged)                     |

**Verified right now:** typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 ·
test:db **114/114** · test:api **405** (28 files, 91.84% lines) · `wrangler dev`
boots, `GET /health` 200 · **`withSystem` call sites = 1**.

### What Phase 6 contains

Four write features and the security debt the brief asked for:

- **Returns** (`0027`) — the first write path with no Phase-3 guards at all, so the
  rules live in the function and nowhere else (D-69).
- **Cashbox report** (`0028`) — one JSON document instead of an N+1.
- **Store pickup** (`0029`) — `PICKED_UP` is a distinct terminal state; stock
  converts exactly once, as for delivery.
- **`withSystem` 3 → 1** (`0030`–`0032`) — attendance, refresh and login lookups are
  now `SECURITY DEFINER` functions (D-71).
- **Per-ASN login limit** — 50 failures per network per 15 min, additive (D-73).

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
| `pnpm test:db`                    | ✅ **114/114** (89 + **25** `api_rls`)                  |
| `pnpm --filter @biggest/api test` | ✅ **405 passed, 28 files**                             |
| same with `--coverage`            | ✅ **91.84% lines / 81.56% branches / 95.6% functions** |
| `wrangler dev` + `GET /health`    | ✅ boots clean, returns 200 `{status:"ok"}`             |
| `node scripts/check-bom.mjs`      | ✅ clean; hook verified by an actually-rejected commit  |
| `node scripts/verify-zip.ps1`     | ✅ 0 secret leaks                                       |

Per-suite counts and what each suite proves: `handoff/TESTS.md`.

## 5. Safety findings

| Check                                        | Result                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `withSystem` call sites                   | **1** (the storefront token resolver). Login, refresh and attendance lookups are now `SECURITY DEFINER` functions (`0030`–`0032`). A test fails if the count rises above 2. |
| B. `claims.app_metadata.roles` in middleware | none as a sole authority — the only use is one half of an intersection with a fresh `user_roles` read                                                                                                                 |
| C. Routes without `requireAuth`              | **2 of 31** — `POST /v1/auth/login`, `POST /v1/auth/refresh`, both public by design                                                                                                                                   |
| D. `company_id`/`branch_id` from input       | none — no schema accepts either; the orchestrators read them from `auth.jwt()` and re-check every id parameter                                                                                                        |
| E. `SECURITY DEFINER` functions              | **16 + 8 helpers** across `0016`, `0022`–`0032`; all owner `postgres`, all `SET search_path`, `proacl` carries no `PUBLIC` grant. `api_rls` blocks 12–14, 20 and 25 assert this. |
| F. Ledger writability                        | `api_rls.sql` ASSERT 11: a direct `INSERT INTO inventory_movements` as `authenticated` still raises `42501` — and every Phase-5/6 path that writes it (sale, transfer, order delivery/pickup, return) goes through a definer function |
| G. Public storefront tenant                  | resolved from a hashed token into a transaction-local GUC; a `company_id` in the body can only cause `SCOPE_VIOLATION` (D-66, `api_rls` block 17)                                     |
| H. `change_log` branch isolation             | fixed in `0026`; `api_rls` block 5 reads real out-of-scope rows (D-67)                                                                                                                |
| I. **Sync batch isolation**                  | **was broken** — one domain raise failed the whole push with a 400. Each entry now reports `REJECTED` in place (D-72)                                                                 |

## 6. Git log (`origin/main..develop`, 42 commits)

```
697cfa7 phase6: returns, cashbox report, store pickup, and the withSystem debt
4190e91 chore(release): sync develop with v0.4.0
91ddb03 phase5(docs): Phase 5 Part 2 handoff, D-66..D-68, and test isolation
3bcc8dc phase5(online-orders): lifecycle orchestrators, storefront token, change_log fix
b25a80f phase5(attendance): correct a punch through fn_correct_attendance (0023)
04f8662 phase5(cashbox): close a till through fn_close_cashbox (0022)
e492a93 phase5(docs): renumber Phase-5 decisions to D-60..D-65 (global uniqueness)
… (see handoff/GIT-LOG.md for all 42 entries)
```

> `7ba3d61` and `9a59138` — the dead session's two commits — are still in `develop`
> for forensic reference. ADR-002's squash-merge is what keeps them off `main`.

`services/api/src` — 47 files: app/env/index, `db/client`, `lib/`, `auth/`, `rbac/`,
`middleware/`, `routes/` (sync, grants, devices, catalog, branches, customers,
settings, sales, cashbox, attendance, onlineOrders, **returns**),
`services/` (sales, transfers, cashbox, attendance, onlineOrders, **returns**), `schemas/`.

`services/api/tests` — **28 test files, 405 tests**. `supabase/tests` — 5 SQL suites,
`api_rls.sql` now **25 assertions**. `packages/db/drizzle` — 27 files, the last being
`0032_login_lookup.sql`.

## 7. Inventory

Non-blocking: Q3 (branch protection — needs a repo admin).


## 8. Decisions

**Phase 6 additions (see `handoff/DECISIONS.md` for the full text):**

- **D-69** — returns own their rules, because `return_documents` has no Phase-3 guards.
- **D-70** — the cashbox report is one document; counts derive from its breakdown array.
- **D-71** — `withSystem` down to 1 call site; a test fails if it rises above 2.
- **D-72** — a domain raise must not fail the whole sync batch.
- **D-73** — per-ASN login limit is additive, and inert without the Cloudflare header.

**Earlier phases** — D-44 … D-68, as recorded in `handoff/DECISIONS.md`.

## 9. Open questions

**Q7 is the only open action, and it is not code:** `release/v0.5.0` must be
squash-merged by a human (`gh` is not installed here). Until then `v0.5.0` is **not**
tagged — a tag must point at a commit that exists on `main`.

**Q6 is resolved**: `v0.4.0` was released this session (squash commit `0c705b7`).
Non-blocking: Q3 (branch protection — needs a repo admin).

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
| Can a return exceed what was sold?                            | No — checked per line under `FOR UPDATE` on the sale; `returns.test.ts > serialises two concurrent partial returns` and `api_rls` block 21.                                      |
| Is pickup stock moved exactly once?                           | `store-pickup.test.ts > refuses a second pickup — a replay, not a second deduction` — the ledger is counted after a replay and is still one row.                                  |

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

Phase 7 — The Storefront. Use the D-60/D-69 patterns: one `SECURITY DEFINER`
orchestrator per write path in a new migration (from `0033`), one `api_rls`
assertion block per orchestrator, and the direct route and the sync push calling
the same service. The public path already has a workable shape — `storefront_tokens`
and the GUC in `fn_create_online_order` (D-66) — which Phase 7 should extend rather
than duplicate.
