<!-- updated: 2026-11-30T18:45:00+02:00 -->

# TESTS — last run of every gate

## Final (Phase 4 complete)

| Gate      | Command                           | Result                                            | Timestamp              |
| --------- | --------------------------------- | ------------------------------------------------- | ---------------------- |
| typecheck | `pnpm typecheck`                  | ✅ 10/10, 0 errors                                | 2026-11-30T18:20+02:00 |
| lint      | `pnpm lint`                       | ✅ 10/10, 0 warnings                              | 2026-11-30T18:22+02:00 |
| build     | `pnpm build`                      | ✅ 2/2                                            | 2026-11-30T18:23+02:00 |
| test:core | `pnpm test:core`                  | ✅ 150 passed                                     | 2026-11-30T18:24+02:00 |
| test:db   | `pnpm test:db`                    | ✅ 97/97 (89 + 8 api_rls)                         | 2026-11-30T18:35+02:00 |
| test:api  | `pnpm --filter @biggest/api test` | ✅ 256 passed, 17 files                           | 2026-11-30T18:30+02:00 |
| coverage  | same with `--coverage`            | ✅ 91.64% lines · 80.29% branches · 93% functions | 2026-11-30T18:30+02:00 |
| api:dev   | `wrangler dev` + `GET /health`    | ✅ boots, 200 `{status:"ok"}`                     | 2026-11-30T18:18+02:00 |

## API suite breakdown (256 tests)

| File                       | Focus                                                               |
| -------------------------- | ------------------------------------------------------------------- |
| `auth.test.ts`             | login, refresh rotation, logout, `/me`, 2FA, lockout                |
| `rbac.test.ts`             | role × permission matrix (parameterised)                            |
| `rbac-live.test.ts`        | roles read from the DB; revocation mid-session                      |
| `grants-flow.test.ts`      | request/list/approve/reject/use, self-approval refused              |
| `sync.test.ts`             | push/pull/cursor/heartbeat, idempotency, pagination, E2E 20 entries |
| `read-endpoints.test.ts`   | catalogue, branches, customers                                      |
| `settings-devices.test.ts` | settings filtering, device tokens, idempotency, token crypto        |
| `rls-through-api.test.ts`  | 4 HTTP-level tenant-isolation tests                                 |
| `idempotency.test.ts`      | replay / mismatch / missing / per-caller key                        |
| `error-contract.test.ts`   | SQLSTATE → RFC 7807 mapping                                         |
| `pin.test.ts`              | PBKDF2, bcrypt fallback, rehash, tamper                             |
| `brute-force.test.ts`      | lockout window, KV + memory backends                                |
| `env.test.ts`              | fail-fast boot validation                                           |
| `users.test.ts`            | lookup, verify, rehash path                                         |
| `logger-ratelimit.test.ts` | JSON logging, budgets                                               |
| `errors.test.ts`           | request-level error shapes                                          |
| `harness.ts` / `setup.ts`  | fixtures + KV stub (not tests)                                      |

## Base verification (start of session)

| Gate                     | Result                                                  |
| ------------------------ | ------------------------------------------------------- |
| typecheck / lint / build | ✅ 10/10 · 10/10 · 2/2                                  |
| test:core                | ✅ 150                                                  |
| test:db                  | ✅ 89                                                   |
| BOM hook                 | ✅ rejected a deliberately BOM'd file                   |
| BOM-only proof           | `git diff --cached --numstat` → `1 1` per stripped file |
