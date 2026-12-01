<!-- updated: 2026-12-01T04:40:00+02:00 -->

# STATE

> **Phase 5 Part 1 is complete on `develop`.** Q2 is resolved (Option C, D-54):
> seven SECURITY DEFINER orchestrators in migration `0016`, six new RLS assertion
> blocks, and the sales/transfers/sync/rate-limit suites that prove them.
> **One item is blocked on a human:** the `v0.4.0` release PR (Part D) still needs
> a manual squash-merge — `gh` is not installed. See `handoff/QUESTIONS.md` Q6.

| Field                   | Value                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **phase**               | 5 Part 1 — sales + transfers: **COMPLETE** (Part D of prompt #6 is human-blocked)                                                                 |
| **branch**              | `develop` (= `origin/develop`, clean, the tip of `develop` (SHA-1 of the last handoff commit)); `main` = `7144600` (tag `v0.3.0`), untouched                                                                               |
| **last completed item** | E — handoff refresh (this file, GIT-LOG, TESTS, DECISIONS, HANDOFF-TO-REVIEWER, BRANCH-CLEANUP, QUESTIONS)                                        |
| **next item**           | Prompt #7 — Phase 5 Part 2 (cashbox close, attendance corrections, online order lifecycle)                                                        |
| **blocked_by**          | **Nothing on the code path.** Part D only: the `v0.4.0` PR must be squash-merged by a human, then `v0.4.0` tagged and `develop` back-merged (Q6). |
| **safe_to_resume_at**   | `services/api/src/services/` → add the Part-2 services, then a new `0022` migration with one orchestrator per write path (D-54 pattern)           |
| **tag**                 | `phase4-done`; `v0.4.0` **not created** (correct: PR not merged)                                                                                  |

## verified_commands (right now)

| Command                              | Result                                                  |
| ------------------------------------ | ------------------------------------------------------- |
| `pnpm typecheck`                     | 10/10, 0 errors ✅                                      |
| `pnpm lint`                          | 10/10, 0 warnings ✅                                    |
| `pnpm build`                         | 2/2 ✅                                                  |
| `pnpm test:core`                     | 150 passed ✅                                           |
| `pnpm test:db`                       | 103/103 ✅ (89 + **14** `api_rls`)                      |
| `pnpm test:api`                      | **313 passed, 21 files** ✅                             |
| coverage (`services/api/src`)        | **90.83% lines · 80.3% branches · 95.34% functions** ✅ |
| `node scripts/validate-workflow.mjs` | CI workflow structurally valid ✅                       |

## What is done and proven

- **Part B — orchestrators.** `packages/db/drizzle/0016_security_definer_orchestrators.sql`
  (applied; the journal has 23 rows). `fn_post_sale`, `fn_cancel_sale`,
  `fn_transfer_approve`, `fn_transfer_ship`, `fn_transfer_receive`,
  `fn_transfer_cancel`, `fn_create_transfer` — all `prosecdef = true`, owner
  `postgres`, `proacl = {postgres=X, authenticated=X}` (no `PUBLIC`).
- **Part C — tests.** `sales.test.ts` (23 cases), `transfers.test.ts` (21),
  `sync.test.ts` (+6 Phase-5 cases), `login-ratelimit.test.ts` (4).
- **Part A — branch cleanup.** `origin/phase4-clean` deleted (identical to its
  archive copy); everything else classified and kept. `handoff/BRANCH-CLEANUP.md`.
- Services, routes and sync all call **one** implementation per write path (D5):
  `createSale` → `fn_post_sale`, `createTransfer` → `fn_create_transfer`.
- Migration `0015` — 3 settings + `next_invoice_seq` as SECURITY DEFINER.

## Fixed while unblocking (all with a test that proves it)

| Symptom (before)                                                      | Cause                                                                                 | Now                                                                 |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Every API sale failed `42501` on the ledger                           | ledger has no INSERT policy; triggers were SECURITY INVOKER                           | D-54: one SECURITY DEFINER orchestrator per write path              |
| 6 sync tests `DUPLICATE (sales_invoice_number_uq)`                    | rejected sales still consumed an invoice number (D-55) + re-used device labels (D-58) | number allocated after validation; unique label per test run        |
| `fn_post_sale` / `fn_create_transfer` 500 on a **device** token       | `cashier_id` / `requested_by` are FKs to `users`; a device is not a user              | D-57: stored NULL after proving the claim is a user **or** a device |
| `refuses a warehouse from another branch` asserted 201                | the fixture was the second warehouse of the **same** branch                           | a real cross-branch warehouse; asserts `400 INVALID_REFERENCE`      |
| `pull delivers the new sale` read from cursor 0 of a long-lived table | page of 500 never reached the new row                                                 | baseline `max(seq)` first, then pull                                |

## Safety net

- `main` = `7144600` (`v0.3.0`); broken history at `archive/main-broken-2026-11-30`.
- Dead session preserved at `phase4-wip-safety-20261130-085534` (+ tag).
- DB backups under `dist/db-before-reset-*.sql`; **no `db:reset` was run** — the
  journal and the tables agree (23 migrations, all present).
- `release/v0.4.0` (`701c187`) still exists: it is deleted only after the PR merge.

## Open questions

Q2 is **resolved** (Option C). Q3 (branch protection) and Q4 (squash-only) remain
non-blocking. **Q6 is the only open action**: the release PR needs a human to
squash-merge it. See `handoff/QUESTIONS.md`.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-01 · biggest-erp

branch          develop = origin/develop, working tree clean            
main            7144600             (= tag v0.3.0, untouched)
release/v0.4.0  701c187             (open PR — squash-merge is a HUMAN action, Q6)
tag v0.4.0      NOT created         (correct: main has not moved)
phase           5 Part 1 COMPLETE    (sales + transfers through 0016 orchestrators)
next            prompt #7 — Phase 5 Part 2 (cashbox close, attendance corrections,
                online order lifecycle). Start at services/api/src/services/,
                migration 0022, one SECURITY DEFINER orchestrator per write path
                + one api_rls block each, routes and sync sharing one service.

gates            typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150
                 test:db 103/103 · test:api 313 (21 files) · coverage
                 90.83% lines / 80.3% branches · /health 200

BLOCKED_ON_HUMAN
  Q6: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0
      → CI green → Squash and merge → reply "PR merged".
      Then: tag v0.4.0 → back-merge main into develop → delete release/v0.4.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000–0011 and the seed (byte-identical to phase3-done).
```
