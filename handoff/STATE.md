<!-- updated: 2026-11-30T23:45:00+02:00 -->

# STATE

> **Release PR open.** `release/v0.4.0` (`701c187`) → `main`. Awaiting CI green,
> then **squash-merge** (ADR-002) and tag `v0.4.0`. Do not delete the release
> branch until the tag is pushed.
> PR body to paste: `handoff/PR-v0.4.0.md`
> https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0

| Field                   | Value                                                                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **phase**               | 5 Part 1 — sales + transfers: **BLOCKED at Q2**                                                                                                                                                      |
| **branch**              | `develop` (`f219e41`) holds all Phase-5 work; `release/v0.4.0` is release-only                                                                                                                       |
| **last completed item** | D1–D7 written (services, routes, sync wiring, 0015, per-IP login limit)                                                                                                                              |
| **next item**           | Resolve **Q2** — the inventory ledger is unwritable by `authenticated`                                                                                                                               |
| **blocked_by**          | **Q2**: `inventory_movements` has no INSERT policy and every ledger trigger is SECURITY INVOKER, so no sale or transfer can post through the API. Decision needed: Option A, B or C (recommended C). |
| **safe_to_resume_at**   | `services/api/src/services/sales.ts` → replace the row inserts with one `fn_post_sale` call (Option C)                                                                                               |
| **tag**                 | `phase4-done`                                                                                                                                                                                        |

## verified_commands (right now)

| Command                               | Result                                           |
| ------------------------------------- | ------------------------------------------------ |
| `pnpm typecheck`                      | 10/10, 0 errors ✅                               |
| `pnpm lint`                           | 10/10, 0 warnings ✅                             |
| `pnpm test:api` (Phase-4 suites only) | 256 passed, 17 files ✅ **no regression**        |
| `node scripts/validate-workflow.mjs`  | CI workflow structurally valid ✅                |
| `pnpm test:db`                        | 97/97 ✅ (unchanged; `api_rls` not yet extended) |
| `pnpm build`                          | 2/2 ✅                                           |

**Not yet green:** `test:api` including the Phase-5 suites — blocked at Q2, so
`sales.test.ts` / `transfers.test.ts` are not written yet. Writing 38 tests against
a path that cannot post would only have produced 38 failures.

## What is done and proven

- `services/api/src/services/sales.ts`, `transfers.ts` — written, typecheck-clean,
  scope checks, idempotency, state machine delegation.
- `services/api/src/routes/sales.ts` — 9 endpoints mounted at `/v1/sales` and
  `/v1/transfers`.
- Sync now applies `sales` and `transfers` through the **same** services (D5).
- Migration `0015` — 3 settings + `next_invoice_seq` as SECURITY DEFINER (proven
  necessary: the function was unusable under RLS).
- Per-IP login limit (D7/D-56) with a KV-aware test reset.

## Safety net

- `main` = `7144600` (`v0.3.0`); broken history at `archive/main-broken-2026-11-30`.
- Dead session preserved at `phase4-wip-safety-20261130-085534`.
- DB backup: `dist/db-before-reset-20261129033714..sql`.

## Open questions

**Q2 is blocking.** Q3 (branch protection) and Q4 (squash-merge-only) are not —
see `handoff/QUESTIONS.md`.
