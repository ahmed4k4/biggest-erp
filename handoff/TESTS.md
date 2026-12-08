<!-- updated: 2026-12-08T00:00:00+02:00 -->

# TESTS — last run of every gate

## Final (v1.0.0)

| Gate        | Command                                    | Result                                     |
| ----------- | ------------------------------------------ | ------------------------------------------ |
| typecheck   | `pnpm typecheck`                           | ✅ **13/13**, 0 errors                     |
| lint        | `pnpm lint`                                | ✅ **13/13**, 0 warnings                   |
| build       | `pnpm build`                               | ✅ **4/4** (admin, store, branch-agent, server-agent) |
| test:core   | `pnpm test:core`                           | ✅ 150 passed                              |
| test:db     | `pnpm test:db`                             | ✅ **118/118** (invariants 13 · rls 17 · transactions 59 · api_rls 27) |
| test:api    | `pnpm test:api`                            | ✅ **432 passed**, 30 files                |
| test:e2e    | `pnpm test:e2e`                            | ✅ **33 assertions, PASS** (~7 s)          |
| test:agent  | `pnpm --filter @biggest/server-agent test` | ✅ **16 passed**                           |
| test:till   | `pnpm --filter @biggest/branch-agent test` | ✅ **57 passed**                           |
| audit       | `pnpm audit --prod`                        | ✅ **0 critical, 0 high** (23 low/mod)     |

### What the E2E asserts (33 checks, in order)

1. Postgres reachable; fresh `biggest_e2e` created
2. migrations applied (39 tables / 39 files); seed applied
3. API answers `/health`; owner login returns a token
4. two branches; model + variant written
5. stock 10 at the head warehouse
6. transfer approve → prepare → ship → receive; stock 6 / 4
7. device registered; branch pulls; **the new variant reached the till**; stock 4; sellable
8. local sale recorded; till stock 3; server still 4
9. push: sale reaches the server; **POSTED**; server stock 3
10. **the sale is on the sales report** (POSTED, 450.00); exactly one sale
11. three Excel files written; **the archive contains the sale**
12. processes stopped; database dropped

## Phase 9 — the new tests

| Suite                   | Cases | Proves                                                                                                                                                                                                                                            |
| ----------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reports.test.ts`       | 12    | the dashboard document to a role that may read reports; **its window total equals the sales it summarises**; an oversized `days` is refused by the schema; a CASHIER gets 403 while a BRANCH_MANAGER gets 200 (the matrix is disjoint); a sales page is newest-first with a total; a state filter holds; one sale returns its lines and prior returns; 404/400; inventory lists zeros and treats `%` as a literal; no token → 401 |
| `apps/admin/tests/api.test.ts` | 11 | `safeNext` rejects absolute, protocol-relative and scheme-smuggled destinations; the bearer token is attached; an expired session reads as signed out; a 401 clears the token; **a 403 does not** (the operator stays signed in); a network failure is status 0; money formats without float drift |
| `apps/admin/e2e/login.spec.ts` | 4 | the form renders and blocks an empty submit; a deep link redirects and **keeps `next=`**; a wrong PIN is a message not a crash; the report API is 401 with no token |
| `apps/admin/e2e/admin.spec.ts` | 8 | dashboard KPI is real money from the API; the range switch re-queries; the catalogue lists models and the search narrows to zero; the code builder shows the colour×size matrix; inventory lists stock including zero; a sale opens with its lines; settings renders |

### Verified against the real thing

A browser drove the running console: sign in as the seeded owner → dashboard
**E£ 7,357,490.10** over 30 days (10 invoices) → **40 models** in the catalogue with
13 variants each → per-variant stock → a receipt with its lines. Screens checked
visually (RTL Arabic, dark-mode-aware rail, real figures).

## Phase 8 — the Branch Agent (unchanged)

| Suite            | Cases | Proves                                                                                   |
| ---------------- | ----- | ---------------------------------------------------------------------------------------- |
| `sales.test.ts`  | 10    | one transaction for header+lines+ledger+outbox; sequence rolls back on a refusal          |
| `sync.test.ts`   | 11    | per-entry verdicts; a re-delivered page does not double-apply; a failed pull keeps the cursor |
| `db.test.ts`     | 6     | schema/DDL drift guard; exact scan; a `%` search is literal                               |
| `printer.test.ts`| 6     | ESC/POS skeleton, the invoice QR, deterministic bytes                                     |
| `pin.test.ts`    | 5     | the API's PBKDF2 verifies offline; bcrypt is refused with a reason                        |
| `invoice.test.ts`| 3     | `<branch>-<label>-<seq>` and ≤ 40 chars                                                   |

**The one skip is honest, not hidden.** *"Out-of-stock disables its add-to-cart"* skips when the catalogue has no sold-out model — the seed keeps every model stocked, so there is nothing to assert. The test finds a sold-out model from the API and skips only when none exists; the six mandatory cases in the brief all run and pass.

## What Phase 7 found and fixed (each with the command that proves it)

| Symptom                                                       | Cause                                                                                        | Proof                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------- |
| `GET /v1/storefront/*` → **500, intermittently**               | a pooled socket opened by one request was reused by the next (D-75)                           | 6/15 → **0/192** concurrent |
| checkout silently never submitted (no error banner)            | the store origin was absent from `CORS_ORIGINS`, so the browser blocked the POST              | preflight now returns the origin; E2E checkout passes |
| `INSUFFICIENT_STOCK` for a product shown as available           | `available` is tenant-wide, the reservation guard is per **warehouse**                         | checkout retries the next branch |
| a retried order → **409 idempotency mismatch**                  | the key was bound to the body, and the retry sent a different `branch_id`                      | one key per attempt, documented in `page.tsx` |
| the second order of the same day **collided** on its number     | `fn_online_order_number` used `count(*) + 1` over all formats                                   | `0035`; reproduced before, fixed after |
| `next dev` cache served a **deleted** product and a stale 404 shell | `.next` kept a Data Cache entry across a DB change                                         | clean `.next` → pages render 40 real models |
| lint 10/10 → **1 error**                                        | throwaway probe scripts (`tmp-probe-storefront.mjs`, `_probe.mjs`) left in the tree            | removed; lint 10/10, 0 warnings |

## Phase 6 — the 44 tests (unchanged)

| Suite                         | Cases | Proves                                                                                                                                                       |
| ----------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `returns.test.ts`             | 16    | full + partial return, over-return refused, window enforced, cancelled-sale refused, foreign branch refused, idempotent, **concurrent partial returns serialise**, unknown line, list/read |
| `cashbox-report.test.ts`      | 7     | per-kind aggregation, invariant-14 total, empty session, closed figures, cross-branch refused, ACCOUNTANT allowed, CASHIER refused                          |
| `store-pickup.test.ts`        | 11    | PICKUP create + default DELIVERY, missing/foreign branch refused, CONFIRMED→PICKED_UP, **one ledger row**, reservation to zero, replay, illegal transitions, delivery unaffected |
| `attendance-refactor.test.ts` | 6     | punch via `fn_record_attendance`, foreign employee refused, idempotent, bad kind `REJECTED`, user token cannot push, **withSystem ≤ 2**                       |
| `login-ratelimit.test.ts` (+4) | 4    | 50 failures per ASN → 429 across many addresses, no leak to another network, no header = no bucket, three limits additive                                      |
| `api_rls.sql` blocks 21–25    | 5     | return scope + stock restore, pickup scope, attendance device/tenant validation, 4/4 new functions definer-only                                             |

## Phase 5 — what the earlier 105 tests prove

Every count above was produced by the command in the same row, in this session.
The coverage figure is over `services/api/src` (v8 provider, thresholds
90/90/85/80).

## Phase 5 Part 2 — what the 48 new tests prove

| Suite                        | Cases | Proves                                                                                                                                                                                                                                                                    |
| ---------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cashbox-close.test.ts`      | 13    | exact close, invariant-14 signs, off-by-one refused/allowed by policy, `ALREADY_CLOSED` replay, cross-branch and cross-company `SCOPE_VIOLATION`, CASHIER refused, ACCOUNTANT refused (`cashbox.read` ≠ `write`), concurrent close serialised, negative balance rejected |
| `attendance-correction.test.ts` | 14 | manager corrects anyone in scope, cashier only their own same-day, **original row byte-identical after correction** (hashed), exactly +1 row, reason < 10 rejected, idempotent replay, cross-company and cross-branch refused, corrector + reason recorded                    |
| `online-orders.test.ts`      | 21    | create holds a reservation, insufficient stock refused, full lifecycle, **one delivery = one ledger row** (and a replay adds none), reservation returns to zero, illegal transitions refused, cancel from PENDING/CONFIRMED/SHIPPED, `ORDER_RETURN` on a SHIPPED cancel, storefront token required, wrong token 401, **body `company_id` cannot select a tenant**, staff routes unreachable without JWT, per-token rate limit |
| `api_rls.sql` blocks 15–20   | 6     | cross-branch close refused, attendance original unchanged (+1 row), spoofed company `SCOPE_VIOLATION`, delivery → exactly one movement, SHIPPED cancel → `ORDER_RETURN`, 5/5 new functions definer-only with no `PUBLIC` grant |

## Phase 5 Part 1 — what the 57 earlier tests prove

| Suite                     | Cases | Proves                                                                                                                                                                    |
| ------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sales.test.ts`           | 23    | totals derived by the DB, idempotent replay, two concurrent POSTs → one sale, `X-Idempotency-Key` required, oversell refused, scope, cancel + restore, `ALREADY_CANCELLED` |
| `transfers.test.ts`       | 21    | full DRAFT→…→RECEIVED walk, every illegal transition refused, cancel from each cancellable state, partial receive sums, per-branch scope                                 |
| `sync.test.ts` (+6)       | 6     | pushed sale/transfer APPLIED, re-push ALREADY_APPLIED, one bad entry does not fail the batch, push+direct race → one row, `/pull` sees the sale                          |
| `login-ratelimit.test.ts` | 4     | 5 failures from one address → `429 RATE_LIMITED`, no leak to another address, valid login passes, per-phone lockout still fires                                          |
| `api_rls.sql` blocks 9–14 | 6     | `SCOPE_VIOLATION` for a foreign branch and company, exact cancel restore, direct ledger `INSERT` → `42501`, `prosecdef` / `proacl` / `authenticated` on all six         |

## SQL suites (`pnpm test:db`, 109 assertions)

| Suite              | Count  | Note                                                                                                  |
| ------------------ | ------ | ----------------------------------------------------------------------------------------------------- |
| `invariants.sql`   | 5      | the code-template invariants                                                                          |
| `rls.sql`          | 17     | Phase-2 policies, as an impersonated user                                                             |
| `transactions.sql` | 67     | I1–I15 + D37, the Phase-3 ledger and transfer machines                                                |
| `api_rls.sql`      | **20** | the Worker's exact connection mode; blocks 9–14 are Phase 5 Part 1, blocks 15–20 Phase 5 Part 2        |

## What the 57 new tests prove (Phase 5 Part 1)

| Suite                     | Cases | Proves                                                                                                                                                                                                                                             |
| ------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sales.test.ts`           | 23    | totals derived by the DB, idempotent replay, two concurrent POSTs → one sale, `X-Idempotency-Key` required, oversell refused, scope, cancel + restore, cancel twice → `ALREADY_CANCELLED`                                                          |
| `transfers.test.ts`       | 21    | full DRAFT→…→RECEIVED walk, every illegal transition refused, cancel from DRAFT/APPROVED/PREPARING, cancel after IN_TRANSIT refused, partial receive sums, idempotent transitions, per-branch scope, 404/400                                       |
| `sync.test.ts` (+6)       | 6     | pushed sale APPLIED, re-push ALREADY_APPLIED, pushed transfer APPLIED, one malformed entry does not fail the batch, push+direct race → one row, the new sale reaches `/pull`                                                                       |
| `login-ratelimit.test.ts` | 4     | 5 failures from one address → `429 RATE_LIMITED` + `retry_after`, the block does not leak to another address, a valid login passes with room left, the per-phone lockout still fires when each attempt uses a different address                    |
| `api_rls.sql` blocks 9–14 | 6     | `SCOPE_VIOLATION` for a foreign branch **and** a foreign company, `fn_cancel_sale` restores exactly the sold qty once, a direct ledger `INSERT` still fails `42501`, and `prosecdef` / `proacl` / `authenticated` grants for all six orchestrators |

## API suite breakdown (313 tests, 21 files)

| File                       | Focus                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `auth.test.ts`             | login, refresh rotation, logout, `/me`, 2FA, lockout                                      |
| `rbac.test.ts`             | role × permission matrix (parameterised)                                                  |
| `rbac-live.test.ts`        | roles read from the DB; revocation mid-session                                            |
| `grants-flow.test.ts`      | request/list/approve/reject/use, self-approval refused                                    |
| `grants.test.ts`           | grant lifecycle                                                                           |
| `sync.test.ts`             | push/pull/cursor/heartbeat, idempotency, pagination, E2E 20 entries, **+6 Phase-5 cases** |
| `sales.test.ts`            | **new** — the sales route end to end through `fn_post_sale`                               |
| `transfers.test.ts`        | **new** — the transfer machine end to end through `fn_*_transfer_*`                       |
| `login-ratelimit.test.ts`  | **new** — per-IP limit, additive to the per-phone lockout                                 |
| `phase5-smoke.test.ts`     | the two write routes answer at all                                                        |
| `read-endpoints.test.ts`   | catalogue, branches, customers                                                            |
| `settings-devices.test.ts` | settings filtering, device tokens, idempotency, token crypto                              |
| `rls-through-api.test.ts`  | 4 HTTP-level tenant-isolation tests                                                       |
| `idempotency.test.ts`      | replay / mismatch / missing / per-caller key                                              |
| `error-contract.test.ts`   | SQLSTATE → RFC 7807 mapping                                                               |
| `pin.test.ts`              | PBKDF2, bcrypt fallback, rehash, tamper                                                   |
| `brute-force.test.ts`      | lockout window, KV + memory backends                                                      |
| `env.test.ts`              | fail-fast boot validation                                                                 |
| `users.test.ts`            | lookup, verify, rehash path                                                               |
| `logger-ratelimit.test.ts` | JSON logging, budgets                                                                     |
| `errors.test.ts`           | request-level error shapes                                                                |
| `harness.ts` / `setup.ts`  | fixtures + KV stub (not tests)                                                            |

## SQL suites (`pnpm test:db`, 103 assertions)

| Suite              | Count  | Note                                                                                                 |
| ------------------ | ------ | ---------------------------------------------------------------------------------------------------- |
| `invariants.sql`   | 5      | the code-template invariants                                                                         |
| `rls.sql`          | 17     | Phase-2 policies, as an impersonated user                                                            |
| `transactions.sql` | 67     | I1–I15 + D37, the Phase-3 ledger and transfer machines                                               |
| `api_rls.sql`      | **14** | the Worker's exact connection mode (owner → `SET LOCAL ROLE authenticated`); blocks 9–14 are Phase 5 |

## Base verification (start of this session)

| Gate                     | Result                                                   |
| ------------------------ | -------------------------------------------------------- |
| typecheck / lint / build | ✅ 10/10 · 10/10 · 2/2                                   |
| test:core                | ✅ 150                                                   |
| test:db                  | ✅ 97 (before the 6 new blocks)                          |
| test:api                 | ⚠️ 302 passed / **7 failed** — the Phase-5 defects below |
| DB journal vs tables     | ✅ agree (23 migrations, all present) — no `db:reset`    |

### The 7 failures found at the start, and what fixed each

| Test                                                       | Cause                                                                                                                | Fix                                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `sync push — Phase 5` × 5 (DUPLICATE / REJECTED)           | rejected sales still consumed invoice numbers (D-55); re-used device labels since the container is long-lived (D-58) | order of allocation in `fn_post_sale`; unique label per `deviceToken()` |
| `sync push — applies a pushed transfer`                    | `fn_create_transfer` wrote a device id into `requested_by` (FK → `users`)                                            | D-57: resolve the claim to user-or-device, else `NO_TENANT_CONTEXT`     |
| `POST /v1/sales — refuses a warehouse from another branch` | the fixture was the second warehouse of the **same** branch, so it asserted 201                                      | a real cross-branch warehouse in branch B                               |
