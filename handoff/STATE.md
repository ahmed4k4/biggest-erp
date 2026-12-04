<!-- updated: 2026-12-04T10:45:00+02:00 -->

# STATE

> **Phase 7 (The Storefront) is complete on `develop`, and the release train moved
> on as well.** Q8 was merged: `origin/main` is the `v0.6.0` squash commit, the tag
> exists, `develop` was back-merged, and `release/v0.7.0` is cut, bumped to `0.7.0`
> and pushed with an open PR (**Q9**). This session finished the storefront, fixed
> four defects it exposed, and refreshed every handoff file.

| Field                   | Value                                                               |
| ----------------------- | ------------------------------------------------------------------- |
| **phase**               | 7 — storefront: **COMPLETE**                                        |
| **branch**              | `develop` = `0e3e230` on the remote (+ 2 local commits, see below)  |
| **main**                | `0f52a5c` = tag **`v0.6.0`** (Phase 6 release, merged)              |
| **release/v0.7.0**      | cut from `develop`, pushed; PR open, awaiting squash-merge (**Q9**) |
| **last completed item** | C — handoff refresh + zips                                          |
| **next item**           | Prompt #11 — Phase 8 (Branch Agent)                                 |
| **blocked_by**          | nothing on the code path; the `v0.7.0` merge is a human click       |
| **safe_to_resume_at**   | `apps/store/`; migrations continue at `0036` (`0033`–`0035` used)   |

## verified_commands (right now)

| Command                                 | Result                                 |
| --------------------------------------- | -------------------------------------- |
| `pnpm typecheck`                        | 10/10, 0 errors ✅                     |
| `pnpm lint`                             | 10/10, 0 warnings ✅                   |
| `pnpm build`                            | 2/2, store static export included ✅   |
| `pnpm test:core`                        | 150 passed ✅                          |
| `pnpm test:db`                          | **118/118** ✅ (89 + **29** `api_rls`) |
| `pnpm test:api`                         | **420 passed, 29 files** ✅            |
| `pnpm --filter @biggest/store test:e2e` | **6 passed, 1 skipped** ✅ (14.8s)     |
| `wrangler dev` + `/health`              | boots clean, 200 ✅                    |

## What Phase 7 delivered

| Piece                       | Where                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Public catalogue functions  | `0033_storefront_catalog.sql` — categories, branches, models, model details; GUC-scoped, `anon`-executable                    |
| Public routes               | `services/api/src/routes/storefront.ts` + `services/storefront.ts` — `/v1/storefront/{categories,branches,models,models/:id}` |
| API client                  | `apps/store/src/lib/api.ts` — `/v1/storefront/*` + `POST /v1/online-orders`, `X-Storefront-Token`                             |
| Cart                        | `apps/store/src/store/cart.ts` — Zustand + `persist` (localStorage), variant-keyed lines                                      |
| Pages                       | `/`, `/category/[slug]`, `/product/[id]`, `/cart`, `/checkout`, `/order/success` — all exported statically, hydration islands |
| Checkout + WhatsApp + Pixel | branch-aware retry, `wa.me` deep link, `PageView`/`ViewContent`/`AddToCart`/`InitiateCheckout`/`Purchase`                     |
| E2E                         | `apps/store/e2e/store.spec.ts` (7 cases), `playwright.config.ts` on port `3100`                                               |

## Fixed this session (each with the proof)

| Symptom (before)                                            | Cause                                                      | Now                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| `GET /v1/storefront/*` **500 under concurrency**            | a pooled socket was reused across requests (D-75)          | per-transaction connection: **0/192** failures |
| checkout **silently never submitted** (no error shown)      | the store origin was not in `CORS_ORIGINS`                 | store ports listed; E2E checkout passes        |
| `INSUFFICIENT_STOCK` on an "available" product              | `available` is tenant-wide; the guard is per **warehouse** | checkout retries the next branch               |
| a branch retry → **409 idempotency mismatch**               | the key was bound to the body                              | one key per attempt                            |
| the **second order of the day collides** on its number      | `fn_online_order_number` used `count(*) + 1`               | `0035`: `max(...) + 1` under an advisory lock  |
| stale `next dev` cache served a deleted product / 404 shell | `.next` Data Cache outlived a DB change                    | clean build renders 40 real models             |
| lint 10/10 → 1 error                                        | throwaway probe scripts left in the tree                   | removed                                        |

## Safety net

- `main` = `0f52a5c` = **`v0.6.0`**; `v0.5.0` and earlier tags are intact.
- Broken history at `archive/main-broken-2026-11-30`; dead session at
  `phase4-wip-safety-20261130-085534` (+ tag) — both untouched.
- **No `db:reset`, no `db:migrate`.** `0035` was applied with `psql -f` and journaled
  by name; the journal and `pg_proc` agree.
- The local dev catalogue was made realistic rather than faked: test-created models
  and warehouses were removed, and one real `stock_receipts` document stocks the
  store branch. No seed file and no test fixture was changed.

## Open questions

Q2, Q6, Q7, Q8 are resolved. **Q9 is the only open action**: merge
`release/v0.7.0`. Q3 (branch protection) remains non-blocking. See
`handoff/QUESTIONS.md`.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-04 · biggest-erp

branch            develop = origin/develop @ 0e3e230 (+ 2 local commits, clean)
main              0f52a5c             (= tag v0.6.0, Phase 6 release, merged)
release/v0.7.0    <pushed>            (open PR — squash-merge is a HUMAN action, Q9)
tag v0.7.0        NOT created          (correct: main has not moved to Phase 7)
phase             7 COMPLETE           (storefront: mig 0033-0035, routes, cart,
                                       pages, checkout+WhatsApp+Pixel, E2E)
next              prompt #11 — Phase 8 (Branch Agent). Start at apps/branch-agent/,
                  migration 0036, one SECURITY DEFINER orchestrator per write path,
                  one api_rls block each.

gates             typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150
                  test:db 118/118 · test:api 420 (29 files) · test:e2e 6 passed
                  1 skipped (no sold-out model in the seed)
                  withSystem call sites = 2 (guard green, D-75 explains why)

BLOCKED_ON_HUMAN
  Q9: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.7.0
      → CI green → Squash and merge → reply "PR merged".
      Then: tag v0.7.0 → back-merge main into develop → delete release/v0.7.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000–0011 and the seed (byte-identical to phase3-done),
  apps/store/next.config.ts `output: "export"` (D-76).
```
