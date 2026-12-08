# release: v1.0.0 — final release: verified, documented, ready

**Merges `release/v1.0.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

**No new business logic.** Phase 11 is the end-to-end proof, the production
documentation and the security audit.

### Added

| Piece                                         | What it does                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `scripts/e2e-full-loop.mjs` (`pnpm test:e2e`) | drives all four products against a real database; 33 assertions        |
| `README.md`                                   | rewritten: architecture, quick start, gates — it was frozen at Phase 6 |
| `docs/DEPLOYMENT.md`                          | Supabase · Cloudflare · the two agents · a restore drill               |
| `docs/USER_MANUAL.md`                         | **Arabic**, for the owner and the cashier                              |
| `docker-compose.yml`                          | the development database the quick start names (it did not exist)      |
| `handoff/RELEASE_NOTES-v1.0.0.md`             | the whole project in one page                                          |

### Fixed — defects the gates could not see before

| #   | Defect                                                                      | Impact                                                                                   | Fix                                                 |
| --- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 1   | The change feed carried only the transactional tables                       | **a product added on the server never reached a till**                                   | `0037` — five catalogue triggers                    |
| 2   | The till's HTTP client never sent `X-Idempotency-Key`                       | **no sale could ever sync** (400 on every push)                                          | `createHttpClient` sets it per request              |
| 3   | `test:db` ran before `db:seed` in CI                                        | **`api_rls` (27 assertions) had never executed**                                         | steps reordered; the suite creates its own fixtures |
| 4   | `fn_record_attendance` treated a NULL `branch_id` as out-of-scope           | a head-office device could not punch                                                     | scope test separated from the nullable branch       |
| 5   | The seed inserted a duplicate-phone twin before its mark                    | **`pnpm db:seed` failed on `0014`**                                                      | the mark travels with the INSERT                    |
| 6   | The seed set `cashbox.close_requires_zero_diff = false`; `0022` says `true` | a fresh database accepted every cashbox discrepancy — **CI red on every clean database** | the seed matches the migration                      |

Defects 1 and 2 are the reason this phase exists: each was invisible to its own
package's tests, and each breaks the system between two packages.

### Security

Production dependencies: **1 critical + 9 high → 0 critical + 0 high**.

`hono` 4.10.8 → 4.12.25 (4 advisories, in the request path), `zod` 3.25.76 → 4.6.6
(verified by all 432 API tests), `cross-spawn` → 7.1.1, plus `postcss`, `unzipper`,
`playwright`. **36 high / 5 critical remain in dev-only dependencies** (vitest, faker,
image tooling) and are documented rather than hidden.

## Gates on this branch

```
typecheck     13/13, 0 errors
lint          13/13, 0 warnings
build         4/4 (admin, store, branch-agent, server-agent)
test:core     150 passed
test:db       116 assertions (invariants 13 · rls 17 · transactions 59 · api_rls 27)
test:api      432 passed, 30 files
server-agent  16 passed
branch-agent  57 passed
test:e2e      33 assertions, PASS
audit --prod  0 critical, 0 high
```

## Review notes

- **Read `git show` for `0037` and `apps/branch-agent/src/sync/engine.ts`.** They are the
  two fixes that change behaviour, and both are small.
- **The E2E asserts on the database, not on responses.** `POST /api/sales` returning 201
  and the row being POSTED with the right total are different claims.
- **The E2E creates and drops its own database** (`biggest_e2e`) and never touches a
  development one, so it is safe to run alongside `pnpm dev`.
- **The ETA stub still sends nothing.** No endpoint, no token, no certificate.
- **`docs/DEPLOYMENT.md` has not been executed against a real account.** It is written
  against the actual `wrangler.toml` and a real migration run; treat the account steps
  as reviewed-but-unproven.
- Not in this release because it is not code: DNS, Cloudflare certificates, and the
  owner's own deployment decisions.

## After the merge

Tag `v1.0.0` on `main`, back-merge into `develop`, delete `release/v1.0.0`.
