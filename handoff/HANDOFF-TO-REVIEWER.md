<!-- updated: 2026-12-04T18:30:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 8

**Status: Phase 8 (The Branch Agent) is complete on `develop` and `release/v0.8.0`.
`v0.7.0` was released (`main` = `3cfe597`). The Phase-8 release PR awaits a human
squash-merge — QUESTIONS Q10.**

---

## PHASE 8 — the till

### 1. State

| Field             | Value                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| phase             | 8 — branch agent: **COMPLETE**                                         |
| branch            | `develop` `bb8a792` · `main` = `3cfe597` = tag **`v0.7.0`**            |
| release branch    | `release/v0.8.0` = `bb8a792`, pushed; versions at `0.8.0`              |
| last completed    | E — handoff refresh + zips                                             |
| next item         | Prompt #12 — Phase 9 (Admin Dashboard)                                 |
| blocked_by        | nothing on the code path; the `v0.8.0` merge awaits a human            |
| safe_to_resume_at | `apps/admin/`; no migration needed (this phase is client-side only)    |

**Verified:** typecheck 11/11 · lint 11/11 · build **3/3** · test:core 150 ·
test:db 118 · test:api 420 · **branch-agent 40 (6 files)** · store E2E 6+1 skip.

### 2. What it is

An Electron app on the cashier's PC. It holds the branch's catalogue, stock,
customers and sales in SQLite, sells with no network, prints an ESC/POS receipt, and
runs a 30-second push/pull loop against `/v1/sync/*`.

| Piece          | Where                             | Contract it keeps                                              |
| -------------- | --------------------------------- | -------------------------------------------------------------- |
| A sale         | `src/main/sales.ts`               | four writes, **one transaction**; invoice `<branch>-<label>-<seq>` |
| Sync push      | `src/sync/engine.ts`              | the server's **per-entry** verdict decides APPLIED/FAILED      |
| Sync pull      | `src/sync/engine.ts`              | page applied, then the cursor — a crash re-delivers, never skips |
| Offline login  | `src/main/pin.ts`                 | the API's PBKDF2 format, 100 000 iterations, verified locally  |
| Printing       | `src/main/printer.ts`             | ESC/POS byte buffer + invoice QR, testable without hardware    |
| Local API      | `src/main/server.ts`              | Hono on **127.0.0.1 only**; serves the UI and `/api/*`          |

### 3. Fixed while building it

| Symptom                                         | Cause                                              | Now                                    |
| ----------------------------------------------- | -------------------------------------------------- | -------------------------------------- |
| a scanned code added nothing to the cart         | the scanner hook kept a second copy of the input   | the code is read from the event itself |
| the production window would open a blank page    | the local server never served the built renderer   | static serving added                   |

### 4. Security review (Phase 8)

| Check                                                     | Result                                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **A. No raw SQL injection in local queries**               | **Clean.** Every POS read is a Drizzle builder or a prepared statement with bound parameters. The only `exec` is the schema DDL in `migrate.ts`, whose SQL is a constant. A test proves a `%` in the search box is matched literally, not as a wildcard. |
| **B. Device token stored safely**                          | The token lives in the SQLite `device_state` row, read by the main process at startup and handed only to the HTTP client. It is never sent to the renderer and never logged. |
| **C. No hardcoded secrets in the Electron bundle**         | **Clean.** The renderer bundle and the main bundle contain no token, key or database URL; the token is data in the local file, not a literal in code. The renderer runs `sandbox: true` with `contextIsolation`. |
| D. Server reachable from the shop network?                  | **No.** The local server binds `127.0.0.1`; the sale endpoint has no remote auth because no remote caller can reach it. |
| E. Can a sale exist only locally?                            | No — the outbox row is written in the same transaction, so a committed sale is always queued. |

### 5. Three-critic results (Phase 8)

**A — Security.** The token never reaches the renderer; the local server is loopback
only; every query is parameterised; the renderer is sandboxed with a CSP that allows
no inline script and no remote code.

**B — Correctness.** A sale is one transaction (a test asserts that an over-stock
rejection leaves stock, sales and the outbox untouched, and that the invoice
sequence rolls back). A `REJECTED` sync entry is `FAILED`, never retried forever. A
re-delivered change-log page does not double-apply. A failed pull leaves the cursor
where it was.

**C — Architecture.** One implementation per concern; the cloud API is unchanged and
the till speaks the endpoints devices already used. The local schema is a documented
mirror with a drift test, so it cannot silently diverge from `schema.ts`.

### 6. Open question

**Q10** — merge `release/v0.8.0`. Not code; `gh` is not installed here.

---

## PHASE 7 (for the record) — the storefront

**Status: Phase 7 is complete on `develop`; `v0.7.0` was tagged on `main` after the
Q9 squash-merge.**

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
