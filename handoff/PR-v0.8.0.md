# release: v0.8.0 — Phase 8 (Branch Agent)

**Merges `release/v0.8.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 8 builds the till. `apps/branch-agent` is an Electron application that runs on
a cashier's PC, keeps the branch's catalogue, stock and sales in a local SQLite file,
and sells with **no internet at all** — then synchronises itself when the line comes
back.

### Features

| Area           | Where                             | Notes                                                      |
| -------------- | --------------------------------- | ---------------------------------------------------------- |
| Desktop shell  | `apps/branch-agent/src/main/`     | `contextIsolation`, `sandbox`, no Node in the renderer     |
| Local database | `src/db/schema.ts` + `migrate.ts` | 15 tables, versioned by `user_version`, asserted by a test |
| Offline sale   | `src/main/sales.ts`               | ONE transaction: header, lines, ledger, outbox             |
| Offline login  | `src/main/pin.ts`                 | the API's PBKDF2 format, verified locally                  |
| Sync — push    | `src/sync/engine.ts`              | per-entry verdicts; `REJECTED` is not retried forever      |
| Sync — pull    | `src/sync/engine.ts`              | page applied, then the cursor moves, same transaction      |
| Sync — loop    | `src/sync/loop.ts`                | every 30 s, skipped if a cycle is running, never fatal     |
| Local API      | `src/main/server.ts`              | Hono on **127.0.0.1:4000**, serves the UI and `/api/*`     |
| POS UI         | `src/renderer/`                   | scanner-driven cart, cash/card, sale-complete screen       |
| Printing       | `src/main/printer.ts`             | ESC/POS byte buffer, invoice QR, Test Print                |

### Notes for reviewers

- **No server change.** This phase is client-side only: no migration, no route, no
  service in `services/api` was touched. The Branch Agent speaks the sync endpoints
  that already existed (`/v1/sync/push`, `/pull`, `/cursor`, `/heartbeat`).
- **The renderer holds no secret.** The device token is read from SQLite at startup
  in the main process only; the bundle contains no token, no key, no database URL.
- **A sale is atomic by construction.** If the ledger wrote and the outbox did not,
  the branch would have sold a shirt the company never hears about — so the four
  writes are one SQLite transaction, and a test asserts the rollback.

### Fixed while building it

- A scan added nothing to the cart: the scanner hook kept a second copy of the input
  state. The code is now read from the event itself.
- The production window would have opened a blank page: the local server never served
  the built renderer. Static serving added.

## Gates on this branch

```
typecheck     11/11, 0 errors
lint          11/11, 0 warnings
build         3/3 (admin, store, branch-agent)
test:core     150 passed
test:db       118/118 assertions
test:api      420 passed, 29 files
test:agent    40 passed, 6 files
test:e2e      6 passed, 1 skipped
```

## Review notes

- **Offline is the design, not a degraded mode.** The methodology follows the SPEC
  (§6): the branch talks only to its agent, and the agent talks to the cloud.
- **Rejected sync entries stop.** A `REJECTED` sale stays `FAILED` with the server's
  code for a human; retrying it forever would be silent data loss (D-80).
- **The local schema is hand-written DDL.** A test fails if `schema.ts` and the DDL
  disagree, because a drift would only surface on a cashier's machine (D-79).
- Deliberately **not** in this release: the admin dashboard (Phase 9), which targets
  `v0.9.0`.
