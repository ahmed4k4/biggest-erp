<!-- updated: 2026-12-08T00:00:00+02:00 -->

# STATE

> **Phase 11 (Final Polish & Production) is complete on `develop` and on
> `release/v1.0.0`.** No new business logic: this phase proved the system end to end,
> documented it, and closed every critical and high vulnerability in production.
> `v0.10.0` is merged and tagged on `main` (`f4b81a5`); `release/v1.0.0` is pushed with
> an open PR (**Q13**).

| Field                   | Value                                                                 |
| ----------------------- | --------------------------------------------------------------------- |
| **phase**               | 11 — final polish, E2E, documentation, production: **COMPLETE**       |
| **branch**              | `develop` = `49ea577` (merge of the v1.0.0 release)                    |
| **main**                | `f4b81a5` = tag **`v0.10.0`** (Phase 10 release, squash-merged)       |
| **release/v1.0.0**      | `e727e42`, pushed; PR open, awaiting (**Q13**)                        |
| **last completed item** | E — handoff refresh + final zips                                      |
| **next item**           | the owner's own deployment — `docs/DEPLOYMENT.md`                     |
| **blocked_by**          | nothing on the code path; the `v1.0.0` merge is a human click         |
| **safe_to_resume_at**   | `docs/DEPLOYMENT.md`; migrations end at **`0037`**                    |

## verified_commands (right now)

| Command                                    | Result                                                     |
| ------------------------------------------ | ---------------------------------------------------------- |
| `pnpm typecheck`                           | **13/13**, 0 errors ✅                                     |
| `pnpm lint`                                | **13/13**, 0 warnings ✅                                   |
| `pnpm build`                               | **4/4** — admin, store, branch-agent, server-agent ✅      |
| `pnpm test:core`                           | 150 passed ✅                                              |
| `pnpm test:db`                             | **116/116** ✅ (invariants 13 · rls 17 · transactions 59 · api_rls 27) |
| `pnpm test:api`                            | **432 passed**, 30 files ✅                                |
| `pnpm test:e2e`                            | **33 assertions, PASS** (~7 s) ✅                          |
| `pnpm --filter @biggest/server-agent test` | **16 passed** ✅                                           |
| `pnpm --filter @biggest/branch-agent test` | **57 passed** ✅                                           |
| `pnpm audit --prod`                        | **0 critical, 0 high** ✅ (23 low/mod)                     |

## What Phase 11 delivered

| Piece | Where | What it does |
| ----- | ----- | ------------ |
| Full-loop E2E | `scripts/e2e-full-loop.mjs` | 33 assertions across all four products, on a database it creates and drops |
| Catalogue feed | `packages/db/drizzle/0037_catalog_change_feed.sql` | a new model/variant now reaches every till |
| Push idempotency | `apps/branch-agent/src/sync/engine.ts` | the till finally sends `X-Idempotency-Key`; sales can sync |
| Attendance scope | `0030_attendance_security.sql` | a branchless head-office device is no longer "out of scope" |
| CI order | `.github/workflows/ci.yml` | `db:seed` before `test:db`, so the SQL suites stop starting empty |
| README | `README.md` | rewritten from the Phase-6 text; mermaid diagram, quick start that runs |
| Deployment | `docs/DEPLOYMENT.md` | Supabase · Cloudflare · both agents · a restore drill |
| User manual | `docs/USER_MANUAL.md` | **Arabic**, for the owner and the cashier |
| Dev database | `docker-compose.yml` | the container the quick start named but did not exist |
| Dependencies | `package.json` | production tree: 0 critical, 0 high |

## What Phase 9 delivered

| Piece            | Where                                 | What it does                                                            |
| ---------------- | ------------------------------------- | ----------------------------------------------------------------------- |
| Report functions | `0036_admin_reports.sql`              | dashboard KPIs, sales page, one sale + lines + returns, stock           |
| Report routes    | `services/api/src/routes/reports.ts`  | `/v1/reports/{dashboard,sales,sales/:id,inventory}`                     |
| API client       | `apps/admin/src/lib/api.ts`           | login, token lifecycle, every read the console makes                    |
| Auth guard       | `apps/admin/src/lib/auth.ts`          | client-side redirect; the API is the real boundary                      |
| Query layer      | `components/admin-query-provider.tsx` | React Query, no retry on a 4xx                                          |
| Dashboard        | `apps/admin/src/app/page.tsx`         | KPI cards + a 30-bar trend, all from the report function                |
| Catalog          | `app/catalog/page.tsx`                | real models, search, category filter, code-builder preview              |
| Inventory        | `app/inventory/page.tsx`              | branch → warehouse → stock per variant; transfer creates a DRAFT        |
| Sales            | `app/sales/page.tsx`                  | paged list, receipt with lines, return form against `fn_process_return` |
| Customers        | `app/customers/page.tsx`              | search; the phone is masked by the API per role                         |
| Settings         | `app/settings/page.tsx`               | keys this role may see; each save appends a version                     |

## Verified end to end (browser run against the real server)

Signed in with the seeded owner PIN → dashboard showed **E£ 7,357,490.10** over 30
days, 10 invoices, low-stock and order cards → catalogue rendered **40 models** with
13 variants each → inventory showed per-variant stock → a sale opened with its lines.
Screens were checked visually (RTL Arabic, dark-mode-aware sidebar, real figures).

## Fixed this session (each with the proof)

| Symptom (before)                          | Cause                                                            | Now                                                   |
| ----------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| CI: "Multiple versions of pnpm specified" | `version: 9` in two action-setup steps vs `packageManager` 10.20 | the key is gone; action reads `packageManager`        |
| the dashboard chart was a solid block     | every bar sat at 100 % of a same-value max                       | bars scale to the real max                            |
| catalogue page: client-side exception     | Radix `Select.Item` refuses an empty value                       | `__all__` sentinel                                    |
| every table page: client-side exception   | `Table` needs `TableWrapper` for its scroll region and label     | wrapped                                               |
| login/API calls failed from the console   | console origin missing from CORS; PNA blocks loopback→loopback   | CORS fixed; PNA documented (deploy behind one origin) |
| vitest failed on every suite              | it collected the Playwright specs                                | `vitest.config.ts` scoped to `tests/`                 |
| E2E tripped the login rate limit          | a login per test vs 5-per-address per 15 min                     | sign in once, reuse `storageState`                    |

## Safety net

- `main` = `ededda4` = **`v0.8.0`**; `v0.7.0` and earlier tags intact.
- Broken history at `archive/main-broken-2026-11-30`; dead session at
  `phase4-wip-safety-20261130-085534` (+ tag) — untouched.
- **One migration this phase: `0036`**, additive (four functions, no table touched).
  Applied with `psql -f` and journaled by name; no `db:reset`, no `db:migrate`.
- No Phase-2…8 table, route or service was modified. The four new routes are additive.

## Open questions

Q2, Q6, Q7, Q8, Q9, Q10 are resolved. **Q11 is the only open action**: merge
`release/v0.9.0`. Q3 (branch protection) remains non-blocking.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-05 · biggest-erp

branch            develop @ 4b22989, clean (pushed)
main              ededda4             (= tag v0.8.0, Phase 8 release, merged)
release/v0.9.0    4b22989, pushed     (PR open — Q11, a HUMAN action)
tag v0.9.0        NOT created          (correct: main has not moved to Phase 9)
phase             9 COMPLETE           (admin console on real report endpoints)
next              prompt #13 — Phase 10 (Reporting & Hardware Integration).
                  migrations continue at 0037.

gates             typecheck 11/11 · lint 11/11 · build 4/4 · test:core 150
                  test:db 118/118 · test:api 432 · admin 11 · admin e2e 12
                  branch-agent 40 · store E2E 6+1skip

BLOCKED_ON_HUMAN
  Q11: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.9.0
       → CI green → Squash and merge → reply "PR merged".
       Then: tag v0.9.0 → back-merge main into develop → delete release/v0.9.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000-0011 and the seed (byte-identical to phase3-done),
  apps/store/next.config.ts and apps/admin/next.config.ts `output: "export"`,
  apps/branch-agent/src/db/migrate.ts PRAGMA user_version (add a block, never edit
  an applied one — an installed till already has the old file on disk).
```
