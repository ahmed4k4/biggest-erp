<!-- updated: 2026-12-01T04:48:00+02:00 -->

# TESTS — last run of every gate

## Final (Phase 5 Part 1 complete)

| Gate      | Command                           | Result                                                  | Timestamp              |
| --------- | --------------------------------- | ------------------------------------------------------- | ---------------------- |
| typecheck | `pnpm typecheck`                  | ✅ 10/10, 0 errors                                      | 2026-12-01T04:10+02:00 |
| lint      | `pnpm lint`                       | ✅ 10/10, 0 warnings                                    | 2026-12-01T04:12+02:00 |
| build     | `pnpm build`                      | ✅ 2/2                                                  | 2026-12-01T04:13+02:00 |
| test:core | `pnpm test:core`                  | ✅ 150 passed                                           | 2026-12-01T04:13+02:00 |
| test:db   | `pnpm test:db`                    | ✅ **103/103** (89 + **14** api_rls)                    | 2026-12-01T04:09+02:00 |
| test:api  | `pnpm --filter @biggest/api test` | ✅ **313 passed, 21 files**                             | 2026-12-01T04:46+02:00 |
| coverage  | same with `--coverage`            | ✅ **90.83% lines · 80.3% branches · 95.34% functions** | 2026-12-01T04:46+02:00 |
| api:dev   | `wrangler dev` + `GET /health`    | ✅ boots, 200 `{status:"ok"}`                           | 2026-11-30T18:18+02:00 |

Every count above was produced by the command in the same row, in this session.
The coverage figure is over `services/api/src` (v8 provider, thresholds
90/90/85/80).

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
