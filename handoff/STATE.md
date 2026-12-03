<!-- updated: 2026-12-03T15:55:00+02:00 -->

# STATE

> **Phase 6 is complete on `develop` (returns, cashbox report, store pickup,
> security debt).** **`v0.4.0` was released this session**: `origin/main` had moved
> to the squash commit `0c705b7`, so it was tagged, `develop` was back-merged
> (`4190e91`), and `release/v0.4.0` was deleted locally and remotely.
> **`release/v0.5.0` is cut and pushed; its PR awaits a human (Q7).**

| Field                   | Value                                                               |
| ----------------------- | ------------------------------------------------------------------- |
| **phase**               | 6 — returns / cashbox report / pickup / security debt: **COMPLETE** |
| **branch**              | `develop` = `697cfa7` (= `origin/develop`, clean)                   |
| **main**                | `0c705b7` = tag **`v0.4.0`** (Phase 4 release, merged)              |
| **release/v0.5.0**      | cut from `develop`, pushed; PR open, awaiting squash-merge (**Q7**) |
| **last completed item** | C — handoff refresh + zips                                          |
| **next item**           | Prompt #9 — Phase 7 (The Storefront)                                |
| **blocked_by**          | nothing on the code path; the `v0.5.0` merge is a human click       |
| **safe_to_resume_at**   | `services/api/src/services/`; migrations continue at `0033`         |

## verified_commands (right now)

| Command                        | Result                                                  |
| ------------------------------ | ------------------------------------------------------- |
| `pnpm typecheck`               | 10/10, 0 errors ✅                                      |
| `pnpm lint`                    | 10/10, 0 warnings ✅                                    |
| `pnpm build`                   | 2/2 ✅                                                  |
| `pnpm test:core`               | 150 passed ✅                                           |
| `pnpm test:db`                 | **114/114** ✅ (89 + **25** `api_rls`)                  |
| `pnpm test:api`                | **405 passed, 28 files** ✅                             |
| coverage (`services/api/src`)  | **91.84% lines · 81.56% branches · 95.6% functions** ✅ |
| `wrangler dev` + `GET /health` | boots clean, 200 `{status:"ok"}` ✅                     |
| `withSystem` call sites        | **1** (was 3; the brief asked for 2) ✅                 |

## What Phase 6 delivered (migrations 0027–0032)

| Migration | Object                                                                                |
| --------- | ------------------------------------------------------------------------------------- |
| `0027`    | `fn_process_return` — the whole return contract (no Phase-3 guards exist for returns) |
| `0028`    | `fn_cashbox_report(uuid) → jsonb` — one document replacing an N+1                     |
| `0029`    | `fulfillment_type` / `pickup_branch_id`, `PICKED_UP` state, `fn_pickup_online_order`  |
| `0030`    | `fn_record_attendance` — removes the attendance `withSystem` site (D-71)              |
| `0031`    | `fn_lookup_refresh_token` — removes the refresh `withSystem` site                     |
| `0032`    | `fn_lookup_login_user` — removes the login `withSystem` site                          |

New routes: `POST|GET /v1/sales/:id/returns`, `GET /v1/sales/:id/returns/:returnId`,
`GET /v1/cashbox-sessions/:id/report`, `POST /v1/online-orders/:id/pickup`.

## Fixed this session (each with the test that proves it)

| Symptom (before)                                                | Cause                                                                                           | Now                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **One bad entry failed the whole sync push with a 400**         | no `try/catch` around the per-entry transaction; the comment promised isolation the code lacked | `REJECTED` reported in place, batch continues (D-72)  |
| `expenses_count` returned the **amount** (75) not the count (2) | `jsonb ->>` on an object built by `jsonb_object_agg` — `-` merges objects instead of extracting | every count read from the breakdown array (D-70)      |
| An ACCOUNTANT could not read any till report                    | `fn_branch_in_scope` against an intentionally empty `branch_ids`                                | role-based rule: accountant/admin company-wide (D-70) |
| `withSystem` still 3 after the attendance refactor              | login and refresh were the same pre-tenant shape and had not been moved                         | both now functions; **1** site left (D-71)            |

## Safety net

- `main` = `0c705b7` = **`v0.4.0`**; `v0.3.0` still points at `7144600`.
- Broken history at `archive/main-broken-2026-11-30`; dead session at
  `phase4-wip-safety-20261130-085534` (+ tag) — both untouched.
- **No `db:reset`, no `db:migrate`** was run. Migrations were applied with `psql -f`
  and journaled by name; the journal and the tables agree (32 rows).
- `release/v0.4.0` was deleted **after** the merge was verified to be a squash
  commit (single parent, title matching the PR).
- Test fixtures own their own warehouses (`00-ORDTEST`, `00-PICKUP`) and release
  their reservations in `afterAll`, so `test:api` before `test:db` is repeatable
  (verified twice in a row).

## Open questions

Q2 resolved (Option C). Q6 **resolved** — the PR was merged. Q3 (branch protection)
and Q4 (squash-only) remain non-blocking. **Q7 is the only open action**: merge
`release/v0.5.0`. See `handoff/QUESTIONS.md`.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-03 · biggest-erp

branch            develop = origin/develop @ 697cfa7, working tree clean
main              0c705b7             (= tag v0.4.0, Phase 4 release, merged)
release/v0.5.0    <pushed>            (open PR — squash-merge is a HUMAN action, Q7)
tag v0.5.0        NOT created          (correct: main has not moved to Phase 5)
phase             6 COMPLETE           (returns, cashbox report, pickup,
                                       security debt — migrations 0027..0032)
next              prompt #9 — Phase 7 (The Storefront). Start at
                  services/api/src/services/ + apps/store/, migration 0033,
                  one SECURITY DEFINER orchestrator per write path + one api_rls
                  block each, routes and sync sharing one service.

gates             typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150
                  test:db 114/114 · test:api 405 (28 files) · coverage
                  91.84% lines / 81.56% branches · /health 200
                  withSystem call sites = 1

BLOCKED_ON_HUMAN
  Q7: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.5.0
      → CI green → Squash and merge → reply "PR merged".
      Then: tag v0.5.0 → back-merge main into develop → delete release/v0.5.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000–0011 and the seed (byte-identical to phase3-done).
```
