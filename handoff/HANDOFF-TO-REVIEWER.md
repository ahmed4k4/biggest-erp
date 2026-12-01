<!-- updated: 2026-12-01T04:55:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 5, Part 1

**Status: Phase 5 Part 1 (sales + transfers) is complete on `develop`. Phase 4 is
tagged `phase4-done` and its release branch `release/v0.4.0` is still unmerged —
the merge is a human click (QUESTIONS Q6), not code.**

---

## 1. State

| Field             | Value                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------ |
| phase             | 5 Part 1 — sales + transfers: **COMPLETE**                                                 |
| branch            | `develop` `57f7041` · `main` = `7144600`, tag `v0.3.0`, untouched                          |
| last completed    | E — handoff refresh                                                                        |
| next item         | Prompt #7 — Phase 5 Part 2 (cashbox close, attendance corrections, online order lifecycle) |
| blocked_by        | nothing on the code path; Part D (release merge) awaits a human                            |
| safe_to_resume_at | `services/api/src/services/` → then migration `0022`. Migrations end at `0016`.            |
| tag               | `phase4-done`; `v0.4.0` **not** created (PR unmerged)                                      |

**Verified right now:** typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 ·
test:db **103/103** · test:api **313** (21 files, 90.83% lines) · `wrangler dev`
boots, `GET /health` 200.

### What this release contains

Migration `0016` — seven `SECURITY DEFINER` orchestrators with JWT-only identity,
`EXECUTE` revoked from `PUBLIC` and granted to `authenticated` only, so the
append-only inventory ledger stays unwritable by the application role while a sale
still posts atomically. Two write routes (`/v1/sales`, `/v1/transfers`) with the
full transfer state machine, the offline path wired to the _same_ services, a per-IP
login limit, and 57 new tests.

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
| F4  | `withSystem` (owner role) at 13 sites                                  | **FIXED**    | 3 audited pre-tenant sites remain (D-49); still 3 after Phase 5                  |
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
| `pnpm test:db`                    | ✅ **103/103** (89 + **14** `api_rls`)                  |
| `pnpm --filter @biggest/api test` | ✅ **313 passed, 21 files**                             |
| same with `--coverage`            | ✅ **90.83% lines / 80.3% branches / 95.34% functions** |
| `wrangler dev` + `GET /health`    | ✅ boots clean, returns 200 `{status:"ok"}`             |
| `node scripts/check-bom.mjs`      | ✅ clean; hook verified by an actually-rejected commit  |
| `node scripts/verify-zip.ps1`     | ✅ 0 secret leaks                                       |

Per-suite counts and what each suite proves: `handoff/TESTS.md`.

## 5. Safety findings

| Check                                        | Result                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `withSystem` call sites                   | **3** (login lookup, refresh-token lookup, attendance FK write) — unchanged by Phase 5. The orchestrators are _not_ a fourth: they keep the caller's `authenticated` role and the Phase-3 triggers run as their owner |
| B. `claims.app_metadata.roles` in middleware | none as a sole authority — the only use is one half of an intersection with a fresh `user_roles` read                                                                                                                 |
| C. Routes without `requireAuth`              | **2 of 31** — `POST /v1/auth/login`, `POST /v1/auth/refresh`, both public by design                                                                                                                                   |
| D. `company_id`/`branch_id` from input       | none — no schema accepts either; the orchestrators read them from `auth.jwt()` and re-check every id parameter                                                                                                        |
| E. `SECURITY DEFINER` functions              | **7 + 4 helpers**, all owner `postgres`, all `SET search_path = public, auth`, `proacl` = `{postgres=X, authenticated=X}` (no `PUBLIC`)                                                                               |
| F. Ledger writability                        | `api_rls.sql` ASSERT 11: a direct `INSERT INTO inventory_movements` as `authenticated` still raises `42501`                                                                                                           |

## 6. Git log (`origin/main..develop`, 32 commits)

```
57f7041 phase5(docs): record D-54..D-59 for the orchestrator path and the test findings
8b3c1b2 phase5(docs): finalize handoff — release record, Q6 merge steps, verified gates
57f7041 phase5(docs): record D-54..D-59 for the orchestrator path and the test findings
625bee7 phase5(tests): per-IP login limit cases (4) — 313 API tests
7c686ce phase5(tests): drop the unused fixture variable (lint 10/10)
4c3e6f6 phase5(security): SECURITY DEFINER orchestrators (0016) + 14 api_rls assertions + 44 sales/transfers tests
c143493 chore(git): prune merged/abandoned branches (fail-closed)
1821513 phase5(docs): refresh STATE with the Q2 blocker and verified gate results
f219e41 phase5(docs): document the inventory-ledger blocker (Q2) with verified evidence
6d867c6 phase5(security): per-IP login limit with KV-aware reset; sync rejects malformed sales
6a874dc phase5(sales): service layer, routes, sync wiring, 0015 settings (D-56/D-57)
eaca1a4 chore(docs): ADR-002 release process (squash-merge rhythm)
a2e2dad chore(ci): GitHub Actions gates + smoke + security
701c187 phase4(release): open v0.4.0 PR
7d10970 release: v0.4.0 — Phase 4 (API worker)
… (Phase-4 history — see handoff/GIT-LOG.md for all 32 entries)
```

> `7ba3d61` and `9a59138` — the dead session's two commits — are still in `develop`
> for forensic reference. ADR-002's squash-merge is what keeps them off `main`.

## 7. Inventory

`services/api/src` — 37 files: app/env/index, `db/client` (`withRole`), `lib/`
(errors, logger, db-errors), `auth/` (routes, middleware, pin, tokens, users,
brute-force), `rbac/`, `middleware/` (errors, idempotency, logging, rate-limit,
request-id, validation), `routes/` (sync, grants, devices, catalog, branches,
customers, settings, **sales**), **`services/` (sales, transfers)**, `schemas/`
(**phase5**).

`services/api/tests` — **21 test files, 313 tests**. `supabase/tests` — 5 SQL suites,
`api_rls.sql` now 14 assertions. `packages/db/drizzle` — 16 migrations, the last
being `0016_security_definer_orchestrators.sql`.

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
- **D-54** — Q2 = Option C: one `SECURITY DEFINER` orchestrator per write path; identity from the JWT, `EXECUTE` to `authenticated` only.
- **D-55** — validate before allocating the invoice number (`next_invoice_seq` is not rollback-safe).
- **D-56** — per-IP login limit (5 / IP / 15 min), additive to the per-phone lockout.
- **D-57** — a device token is not a person: `cashier_id` / `requested_by` are NULL for it, after the claim is proven to be a user _or_ a device in the tenant.
- **D-58** — unique device label per test run; KV resets between cases.
- **D-59** — `api_rls.sql` asserts scope, grants and ledger lockdown together (8 → 14 blocks).

_(Note: the Phase-4 document used D-54/D-55 for git-flow and migration `0014`; those
two numbers were reused here for different, later decisions. The Phase-4 ones are
recorded in ADR-001/ADR-002 and in state history, not renumbered, to avoid rewriting
earlier handoff files. If numbering must be globally unique, renumber these to
D-60.. and update this file — every new decision is also logged in
`handoff/DECISIONS.md`.)_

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
| `withSystem` still 3?                                                                 | Yes — unchanged by Phase 5.                                                                                          |
| Ledger still unwritable by the application role?                                      | Yes — ASSERT 11 (`42501` on a direct `INSERT`).                                                                      |

**B — Correctness.**

| Question                                                      | Evidence                                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Idempotency under concurrency for `fn_post_sale`?             | `sales.test.ts > two concurrent POSTs with the same client_uuid create one sale`; `sync.test.ts > a push and a direct POST of the same client_uuid produce one sale`           |
| Does `fn_cancel_sale` restore exactly the qty?                | `api_rls.sql` ASSERT 10 traces it on the ledger: −3 on post, +3 once on cancel, unchanged on the second (statuses `CANCELLED` then `ALREADY_CANCELLED`)                        |
| Does the transfer machine still match the Phase-3 invariants? | The orchestrators only `UPDATE transfers SET state = …`; `trg_transfer_state_guard` still validates every transition. `transfers.test.ts` asserts each illegal one is refused. |
| Is a rejection free of side effects?                          | Yes — D-55: nothing is allocated before validation.                                                                                                                            |
| Does the device path diverge from the direct path?            | No — both call `createSale` / `createTransfer` (one Prisma-style service each), asserted by the two cross-path tests above.                                                    |

**C — Architecture.**

| Question                                             | Answer                                                                                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Do direct routes and sync share one implementation?  | Yes — `routes/sales.ts` and `routes/sync.ts` both call `services/sales.ts` / `services/transfers.ts`.     |
| Is the branch cleanup fail-closed?                   | Yes — one deletion, proven byte-identical to an archive branch; everything ambiguous kept and listed.     |
| Is the RBAC matrix still the single source of truth? | Yes — one `ROLE_PERMISSIONS` map; no route has an ad-hoc role check.                                      |
| Does anything regress Phase 2/3?                     | No — `test:db` 103/103 and `test:core` 150 green; frozen SQL byte-identical to `phase3-done`.             |
| Is business logic leaking into PL/pgSQL?             | Only orchestration. Arithmetic stays in the Phase-3 triggers; revisit if the functions grow rules (D-54). |

## 11. Next item

Phase 5 Part 2 — cashbox close, attendance corrections, online order lifecycle.
Use the D-54 pattern: one `SECURITY DEFINER` orchestrator per write path in a new
migration `0022`, one `api_rls` assertion block per orchestrator, and the direct
route and the sync push calling the same service.
