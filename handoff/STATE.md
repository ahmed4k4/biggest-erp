<!-- updated: 2026-12-03T12:25:00+02:00 -->

# STATE

> **Phase 5 Part 2 is complete on `develop` (cashbox close, attendance corrections,
> online orders).** Decisions D-54..D-59 were renumbered to **D-60..D-65** for global
> uniqueness (Part B of prompt #7), and Part 2 added **D-66..D-68**.
> **One item is still blocked on a human:** the `v0.4.0` release PR has not been
> merged — `origin/main` is still `7144600`, so no tag was created. Q6.

| Field                   | Value                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **phase**               | 5 Part 2 — cashbox / attendance / online orders: **COMPLETE** (release merge still human-blocked)                                                 |
| **branch**              | `develop` = `3bcc8dc` (= `origin/develop`, clean); `main` = `7144600` (tag `v0.3.0`), untouched                                                   |
| **last completed item** | D — handoff refresh + zips                                                                                                                        |
| **next item**           | Prompt #8 — Phase 6 (returns flow, cashbox reports, store pickup)                                                                                 |
| **blocked_by**          | **Nothing on the code path.** Part A only: the `v0.4.0` PR must be squash-merged by a human, then `v0.4.0` tagged and `develop` back-merged (Q6). |
| **safe_to_resume_at**   | `services/api/src/services/`; migrations continue at `0027`                                                                                       |
| **tag**                 | `phase4-done`; `v0.4.0` **not created** (correct: PR not merged)                                                                                  |

## verified_commands (right now)

| Command                        | Result                                                 |
| ------------------------------ | ------------------------------------------------------ |
| `pnpm typecheck`               | 10/10, 0 errors ✅                                     |
| `pnpm lint`                    | 10/10, 0 warnings ✅                                   |
| `pnpm build`                   | 2/2 ✅                                                 |
| `pnpm test:core`               | 150 passed ✅                                          |
| `pnpm test:db`                 | **109/109** ✅ (89 + **20** `api_rls`)                 |
| `pnpm test:api`                | **361 passed, 24 files** ✅                            |
| coverage (`services/api/src`)  | **91.82% lines · 81.1% branches · 95.4% functions** ✅ |
| `wrangler dev` + `GET /health` | boots clean, 200 `{status:"ok"}` ✅                    |

## What Part 2 delivered (migrations 0022–0026)

| Migration | Object                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| `0022`    | `fn_close_cashbox` + `fn_cashbox_close_requires_zero_diff` (policy over Phase-3 invariant 14)                              |
| `0023`    | `fn_correct_attendance` (append-only correction; authorisation + idempotency over Phase-3 guards)                          |
| `0024`    | `fn_create/confirm/ship/deliver/cancel_online_order`, `trg_online_order_state_guard`, `fn_online_order_number`             |
| `0025`    | `storefront_tokens`, `fn_resolve_storefront_token` (tenant pinned in a transaction-local GUC), `fn_issue_storefront_token` |
| `0026`    | **Security fix:** `change_log_select` now honours `branch_scope` (D-67)                                                    |

Routes: `POST /v1/cashbox-sessions/:id/close`, `POST /v1/attendance/:id/correct`,
`POST /v1/online-orders` (public, storefront token), `…/staff`, `GET /:id`,
`POST /:id/{confirm,ship,deliver,cancel}`.

> **Numbering note.** Filenames `0017`–`0021` are already rows in `_migrations`
> (the abandoned Phase-4 session's `device*` objects, since dropped but still
> journaled). `migrate.mjs` skips by name, so reusing those numbers would have made
> the runner silently skip these migrations. Part 2 therefore starts at `0022`; the
> gap is deliberate and documented in `0022`'s header (D-61).

## Fixed this session (each with the test that proves it)

| Symptom (before)                                                      | Cause                                                                                | Now                                                                 |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Concurrent cashbox close returned `400 CASHBOX_ALREADY_CLOSED`        | check-then-close read `closed_at` before taking the row lock                         | `FOR UPDATE` first, so the loser sees the replay (`ALREADY_CLOSED`) |
| `close_requires_zero_diff = false` was unreachable                    | `close_cashbox_session` hard-raises on any non-zero difference regardless of policy  | the five closing columns are written under the same lock            |
| ACCOUNTANT could close a till                                         | my service role list contradicted the RBAC matrix (`cashbox.read` ≠ `cashbox.write`) | ACCOUNTANT refused, matrix is the authority                         |
| BRANCH_MANAGER got `PERMISSION_DENIED` on attendance correction       | the matrix is disjoint: managers hold `write_own_branch` without `write_own`         | `requireAnyPermission` (D-68)                                       |
| **A DEVICE could read every branch of its company from `change_log`** | `change_log_select` checked only `can_see_company`; the API's own `WHERE` masked it  | `0026` adds the `branch_scope` check (D-67)                         |
| `fn_check_stock_available` used as a boolean                          | it returns `void` and RAISES; it cannot appear in a `WHERE`                          | `fn_on_hand(...) < reserved_qty` in `fn_confirm_online_order`       |
| Reservations held against an empty warehouse                          | the create function took the branch's _first_ warehouse                              | the warehouse that actually stocks the variant, with a fallback     |

## Safety net

- `main` = `7144600` (`v0.3.0`); broken history at `archive/main-broken-2026-11-30`.
- Dead session preserved at `phase4-wip-safety-20261130-085534` (+ tag).
- **No `db:reset`, no `db:migrate`** was run. Migrations were applied with `psql -f`
  and journaled by name; the journal and the tables agree (26 rows).
- `release/v0.4.0` (`701c187`) still exists: it is deleted only after the PR merge.
- Test-fixture cleanup this session (documented, scoped, verified): 6 attendance rows
  in branches CAA/CAB (deleted with the append-only trigger disabled for one
  transaction and restored in the same COMMIT), and all rows in `online_orders` /
  `online_order_lines` / `online_order_reservations`, a table created this session
  whose only writer is the test suite.

## Open questions

Q2 is **resolved** (Option C). Q3 (branch protection) and Q4 (squash-only) remain
non-blocking. **Q6 is the only open action**: the release PR needs a human to
squash-merge it. See `handoff/QUESTIONS.md`.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-03 · biggest-erp

branch          develop = origin/develop @ 3bcc8dc, working tree clean
main            7144600             (= tag v0.3.0, untouched)
release/v0.4.0  701c187             (open PR — squash-merge is a HUMAN action, Q6)
tag v0.4.0      NOT created         (correct: main has not moved)
phase           5 Part 2 COMPLETE    (cashbox close, attendance corrections, online
                                     orders — migrations 0022..0026)
next            prompt #8 — Phase 6. Start at services/api/src/services/,
                migration 0027, one SECURITY DEFINER orchestrator per write path
                + one api_rls block each, routes and sync sharing one service.

gates            typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150
                 test:db 109/109 · test:api 361 (24 files) · coverage
                 91.82% lines / 81.1% branches · /health 200

BLOCKED_ON_HUMAN
  Q6: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0
      → CI green → Squash and merge → reply "PR merged".
      Then: tag v0.4.0 → back-merge main into develop → delete release/v0.4.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000–0011 and the seed (byte-identical to phase3-done).
```
