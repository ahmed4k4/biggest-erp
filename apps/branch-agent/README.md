# apps/branch-agent

**The till that works offline.** Electron + SQLite on the cashier's PC. It sells with
no internet at all, records every sale locally, and synchronises itself when the line
comes back.

```
cashier action ──► local SQLite (one transaction) ──► receipt
                        │
                        └─► sync_outbox ──► every 30 s ──► POST /v1/sync/push
                        └─◄────────────────────────────── GET  /v1/sync/pull?cursor
```

## Running it

```bash
pnpm dev:agent          # Vite (renderer, :4001) + Electron, HMR
pnpm build              # renderer/ + dist/main/index.js
pnpm --filter @biggest/branch-agent package   # electron-builder installer
```

The database lives in Electron's `userData` directory (`branch.db`), created and
migrated on first run. In development the API is expected at
`http://127.0.0.1:8787` (`BRANCH_API_BASE` overrides it).

## How it is put together

| Piece           | Where                            | What it owns                                                                     |
| --------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| Schema + DDL    | `src/db/schema.ts`, `migrate.ts` | The local tables, versioned by `PRAGMA user_version`                             |
| Reads           | `src/db/queries.ts`              | Catalogue, stock (`sum(qty)`, never a column), customers                         |
| A sale          | `src/main/sales.ts`              | Invoice number, header, lines, ledger and outbox in **one** transaction          |
| Offline login   | `src/main/pin.ts`                | PBKDF2 verification of the server's own hash format                              |
| Printing        | `src/main/printer.ts`            | ESC/POS receipt as a byte buffer, QR of the invoice number                       |
| Sync engine     | `src/sync/engine.ts`             | Push the outbox, pull the change log, per-entry verdicts                         |
| Background loop | `src/sync/loop.ts`               | One cycle every 30 s, non-blocking, status for the UI                            |
| Local API       | `src/main/server.ts`             | Hono on **127.0.0.1:4000**; serves the UI and `/api/*`                           |
| Electron entry  | `src/main/index.ts`              | SQLite → server → window; `contextIsolation`, `sandbox`, no Node in the renderer |
| POS UI          | `src/renderer/`                  | Login, scanner-driven cart, cash/card checkout                                   |

## The rules that keep the money right

- **A sale is atomic.** Header, lines, ledger and outbox row commit together or not
  at all. A sale the company never hears about is the one bug this design refuses.
- **The invoice number is per device**: `<branch>-<label>-<seq>`, with the label
  clamped so the whole string fits the server's `varchar(40)`. Two offline tills in
  one branch cannot collide.
- **Stock is the ledger.** `sum(qty)` for this branch's warehouse — never a number
  that a pull could overwrite.
- **A rejection is not a retry loop.** `REJECTED` from the server marks the entry
  `FAILED` with the code, for a human; retrying forever would hide the loss.
- **Offline is normal.** The status pill says "offline · N to sync" and the till
  keeps selling. The loop is an optimisation, not a dependency.

## Boundaries

- The local server binds `127.0.0.1` only. A till is not reachable from the shop's
  wifi, and its sale endpoint carries no remote authentication by design.
- The renderer runs with `sandbox: true` and no Node integration; it reaches the
  machine only through `/api`.
- The device token is read from the SQLite `device_state` row at startup and never
  enters the renderer bundle.

## Open questions (answered by this implementation)

1. **Printer** — ESC/POS via `node-thermal-printer`, receipt built as a testable byte
   buffer, "Test Print" in the settings path. Cash-drawer kick is a printer command
   and ships in the same buffer when enabled.
2. **Migrations** — run on start inside a transaction with `user_version`; they only
   ever add tables, so the first sale is never blocked.
3. **Branch identity** — provisioned once into `device_state`; without a token the
   app still sells and simply does not sync.
