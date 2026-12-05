<!-- updated: 2026-12-05T09:30:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 9

**Status: Phase 9 (Admin Dashboard) is complete on `develop` and `release/v0.9.0`.
`v0.8.0` was released (`main` = `ededda4`). The Phase-9 release PR awaits a human
squash-merge — QUESTIONS Q11.**

---

## PHASE 9 — the console

### 1. State

| Field             | Value                                                                 |
| ----------------- | --------------------------------------------------------------------- |
| phase             | 9 — admin dashboard: **COMPLETE**                                     |
| branch            | `develop` `1923ec6` · `main` = `ededda4` = tag **`v0.8.0`**           |
| release branch    | `release/v0.9.0` = `1923ec6`, pushed; versions at `0.9.0`             |
| last completed    | D — handoff refresh + zips                                            |
| next item         | Prompt #13 — Phase 10 (Reporting & Hardware Integration)               |
| blocked_by        | nothing on the code path; the `v0.9.0` merge awaits a human           |
| safe_to_resume_at | `apps/admin/`; migrations end at **`0036`**                          |

**Verified:** typecheck 11/11 · lint 11/11 · build **4/4** · test:core 150 ·
 test:db 118 · test:api 432 · **admin 11** · **admin e2e 12** · branch-agent 40.

### 2. What it is

A static-export Next console that talks to the API with the operator's JWT. Four
report functions (`0036`) compute every figure in SQL, so a card cannot disagree
with the page it links to.

| Piece            | Where                                  | Contract it keeps                                        |
| ---------------- | -------------------------------------- | -------------------------------------------------------- |
| Report functions | `0036_admin_reports.sql`               | SECURITY INVOKER, RLS decides visibility; windows clamped |
| Report routes    | `routes/reports.ts`                    | `requireAuth` + a permission on every route               |
| API client       | `apps/admin/src/lib/api.ts`            | one short-lived token; 401 signs out, 403 does not        |
| Auth guard       | `apps/admin/src/lib/auth.ts`           | a usability layer; the API is the boundary                |
| Pages            | `apps/admin/src/app/*`                 | dashboard, catalogue, inventory, sales, customers, settings |

### 3. Fixed this session

| Symptom                                     | Cause                                                     | Now                                  |
| ------------------------------------------- | --------------------------------------------------------- | ------------------------------------ |
| CI red on every run                         | `version: 9` vs `packageManager` 10.20 in action-setup     | the key is gone; reads `packageManager` |
| the trend chart was a solid block           | every bar at 100 % of a same-value max                     | bars scale to the real max           |
| catalogue / table pages threw               | Radix `Select` empty value; `Table` needs `TableWrapper`    | sentinel + wrapper                   |

### 4. Security review (Phase 9)

| Check                                              | Result                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **A. Admin token stored safely, no secrets in bundle** | **Clean.** One access token in `localStorage`, no refresh token; no `JWT_SECRET` / `DATABASE_URL` / `service_role` / storefront token in `apps/admin/out`. CSP forbids inline script and there are no third-party scripts. |
| **B. All API calls use the user's JWT**             | **Clean.** The client attaches `Authorization: Bearer <jwt>` and nothing else — no service key anywhere in the console. |
| **C. Pages protected by `requireAuth` + RBAC**      | **Yes.** Every route the console calls carries `requireAuth` and a `requirePermission` / `requireAnyPermission`; a test asserts the report endpoint is 401 with no token and 403 for a CASHIER. |
| D. Open redirect via `?next=`                        | **Closed.** `safeNext` accepts only a path on this origin; absolute, protocol-relative and scheme-smuggled values become `/` (tested). |
| E. Can a caller read another branch's stock?         | **No.** The inventory report 404s a warehouse the caller cannot see before it is queried. |

### 5. Three-critic results (Phase 9)

**A — Security.** The token never leaves the browser's storage; the API is the only
boundary and every route checks it; the open redirect is closed by a tested guard.

**B — Correctness.** The dashboard total is asserted equal to the sales it summarises;
window and page limits are clamped in the database; the trend scales to the real max;
a 403 does not sign the operator out.

**C — Architecture.** The console adds no write path the API lacks — the catalogue
previews codes rather than POSTing to nothing. The report functions are invoker-only,
so RLS stays the single authority on visibility.

### 6. Open question

**Q11** — merge `release/v0.9.0`. Not code; `gh` is not installed here.

---

## PHASE 8 (for the record) — the Branch Agent

**Status: Phase 8 is complete on `develop`; `v0.8.0` was tagged on `main` after the
Q10 squash-merge.**

---

## 1. State

| Field             | Value                                                            |
| ----------------- | ---------------------------------------------------------------- |
| phase             | 7 — storefront: **COMPLETE**                                     |
| branch            | `develop` `7ba3de0` · `main` = `0f52a5c` = tag **`v0.6.0`**      |
| release branch    | `release/v0.7.0` = `7ba3de0` (same tree as `develop`), pushed    |
| last completed    | C — handoff refresh + zips                                       |
| next item         | Prompt #11 — Phase 8 (Branch Agent)                              |
| blocked_by        | nothing on the code path; the `v0.7.0` merge awaits a human      |
| safe_to_resume_at | `apps/store/` → then migration `0036`. Migrations end at `0035`. |

**Verified right now:** typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 ·
test:db **118/118** · test:api **420** (29 files) · test:e2e **6 passed, 1 skipped** ·
`wrangler dev` boots, `GET /health` 200.

### What Phase 7 contains

- **Public catalogue** (`0033`) — four `SECURITY DEFINER` functions reading the
  tenant from the GUC set by `fn_resolve_storefront_token`; `EXECUTE` → `anon`.
- **Routes** — `GET /v1/storefront/{categories,branches,models,models/:id}`.
- **Store** — API client, Zustand cart (variant-keyed, persisted), six statically
  exported pages, WhatsApp checkout, Meta Pixel.
- **E2E** — 7 Playwright cases against `next dev` and the real API.

## 2. What this session found and fixed

Four defects, none of which the Phase-7 code alone would have revealed:

| #   | Defect                                                          | Fix                                                       |
| --- | --------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | **`/v1/storefront/*` 500'd intermittently under concurrency**   | per-transaction connections (D-75): 6/15 → **0/192**      |
| 2   | **Checkout submitted nothing, silently** — no error, no request | store origins added to the CORS allow-list                |
| 3   | **The second order of the day collided** on its number          | `0035`: `max(today) + 1` under a per-tenant advisory lock |
| 4   | A branch retry returned **409** instead of creating the order   | one idempotency key per attempt, not per tap              |

Defect 1 is the important one. It is a runtime-only race: Cloudflare binds every I/O
object to the request that created it, and postgres.js reused a pooled socket across
requests. It cannot appear in the vitest harness, which is sequential and in-memory —
only a concurrent request against `wrangler dev` shows it. It was found by doing
exactly that.

## 3. Test results

| Command                                 | Result                              |
| --------------------------------------- | ----------------------------------- |
| `pnpm typecheck`                        | 10/10, 0 errors                     |
| `pnpm lint`                             | 10/10, 0 warnings                   |
| `pnpm build`                            | 2/2, store exported statically      |
| `pnpm test:core`                        | 150 passed                          |
| `pnpm test:db`                          | **118/118** (89 + **29** `api_rls`) |
| `pnpm --filter @biggest/api test`       | **420 passed, 29 files**            |
| `pnpm --filter @biggest/store test:e2e` | **6 passed, 1 skipped**, exit 0     |

The skip is the _out-of-stock_ case: the seed keeps every model stocked, so the test
finds no sold-out model and says so rather than inventing one. The six cases the
brief names all run and pass.

## 4. Security review

| Check                                            | Result                                                                                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `X-Storefront-Token` only on public endpoints | **Yes** — read in `routes/storefront.ts` and the online-order route only; a test asserts it authorises no staff route                                                                          |
| B. No secrets in the client bundle               | **Clean** — no `JWT_SECRET` / `DATABASE_URL` / `postgres://` under `apps/store/out` or `.next/static`                                                                                          |
| C. `fn_storefront_catalog_*` enforce the tenant  | **Yes** — every function filters on `fn_storefront_tenant()`; `api_rls` block 26: **46 models for the tenant, 0 for a foreign tenant**, and a missing GUC raises rather than returning nothing |
| D. `withSystem` call sites                       | **2** — the guard passes; `withPreTenant` (no role) carries login and refresh (D-75)                                                                                                           |
| E. Storefront token is public                    | By design (D-74): it pins a tenant for reads. It is inlined in the bundle, which is why its reach is asserted by a test                                                                        |

## 5. Git log (`origin/main..develop`, 53 commits)

```
7ba3de0 phase7(store): E2E suite, branch-aware checkout, handoff refresh
4211efe phase7(api): per-transaction connections, storefront CORS, online-order numbering (0035)
c55099a phase7(store): connect the storefront to the API (B2-B5)
78fd835 phase7(api): storefront branches read + detail shape fix
0e3e230 phase7(storefront): public catalogue endpoints (0033) + invoice length fix (0034)
c0e9110 release: v0.7.0 - Phase 7 (Storefront)
… (see handoff/GIT-LOG.md for the rest)
```

## 6. Inventory

`packages/db/drizzle` — **36 files**, the last being `0035_online_order_number_fix.sql`.
`services/api/tests` — **29 files, 420 tests**. `supabase/tests` — 5 suites,
`api_rls.sql` now **29 assertions**. `apps/store` — 6 routes, 7 E2E cases.

## 7. Decisions

- **D-74** — the public catalogue reads through GUC-scoped `SECURITY DEFINER`
  functions; the token is the tenant and can only ever be _rejected_ as a parameter.
- **D-75** — one connection per transaction; the pool belongs in a proxy.
- **D-76** — `output: "export"` with hydration islands — a deliberate trade.
- **D-77** — the order number is `max(today) + 1` under an advisory lock.

Full text: `handoff/DECISIONS.md`.

## 8. Three-critic results

**A — Security.**

| Question                                                  | Result                                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Can a token read another tenant's catalogue?              | **No** — `api_rls` ASSERT 26 (46 vs 0) and `storefront.test.ts > never returns another tenant's model`           |
| Does a missing or wrong token return a partial catalogue? | **No** — 401 with `STOREFRONT_TOKEN_REQUIRED` / `…_INVALID`; "no tenant" never looks like "no products"          |
| Can the token reach a staff route?                        | **No** — `storefront.test.ts` asserts both `/v1/catalog/models` and `/v1/online-orders` (staff list) are 401/403 |
| Is the tenant ever taken from the request body?           | **No** — no storefront function takes a company parameter at all                                                 |
| Did the connection change widen any permission?           | **No** — `withRole` still sets `LOCAL ROLE authenticated` + claims; `withPreTenant` sets _no_ role               |

**B — Correctness.**

| Question                                               | Evidence                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Does the same request still succeed under concurrency? | **192 concurrent storefront reads → 0 failures** (was 6/15)                                                            |
| Does a double-tap create one order?                    | Idempotent by `client_uuid`; the retry path generates a _new_ key per attempt, which is what a different body requires |
| Can an order reserve stock that does not exist?        | No — `trg_reservation_guard` refuses under an advisory lock                                                            |
| Is the order number unique per day?                    | `0035`; reproduced the collision before, gone after                                                                    |
| Does a failed checkout lose the basket?                | No — the success page clears the cart, not the checkout page                                                           |
| Does the build produce a real site?                    | 40 product pages prerendered; verified in a browser (h1, price, 13 size buttons)                                       |

**C — Architecture.**

| Question                                    | Answer                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| Is there one implementation per concern?    | Yes — one `services/storefront.ts`, one `lib/api.ts`, one cart store           |
| Did any existing API business logic change? | No — only new routes; `app.ts` gained one line                                 |
| Does the store Depend on a server?          | No — `output: "export"` (D-76), verified by serving `out/` statically          |
| Could a new developer build the store?      | Yes — `apps/store/.env.example` documents the two variables a real build needs |

## 9. Open questions

**Q9 is the only open action, and it is not code:** `release/v0.7.0` must be
squash-merged by a human (`gh` is not installed here). Until then `v0.7.0` is **not**
tagged — a tag must point at a commit that exists on `main`.

## 10. Next item

Phase 8 — the Branch Agent. Migrations continue at `0036`. The same patterns apply:
one `SECURITY DEFINER` orchestrator per write path, one `api_rls` assertion block
each, and the direct route and the sync push calling the same service. The local
connection rule (D-75) applies to any new long-lived process as well.
