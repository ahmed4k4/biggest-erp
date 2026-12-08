# release: v0.10.0 — Phase 10 (Server Agent & Hardware)

**Merges `release/v0.10.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 10 is the work that cannot live in a Worker: a Head Office service holding a real
`pg_dump` binary and a disk, and the screens a technician uses to prove a till's printer
and scanner work before the shop opens.

### Features

| Area           | Where                                | Notes                                                           |
| -------------- | ------------------------------------ | --------------------------------------------------------------- |
| Backups        | `apps/server-agent/src/backup.ts`    | `pg_dump` nightly → `backups/{daily,weekly,monthly}`; 7/4/12    |
| Excel archive  | `apps/server-agent/src/excel.ts`     | streaming `.xlsx`, `archive/YYYY/YYYY-MM/week-WW/`              |
| Report sources | `apps/server-agent/src/reports.ts`   | paged cursor, parameterised; stock as at the window's end       |
| Scheduler      | `apps/server-agent/src/scheduler.ts` | two cron jobs, injected; a failed job does not stop the clock   |
| Dashboard      | `apps/server-agent/src/dashboard.ts` | `127.0.0.1:4001`, last run, disk, pools, two connection lights  |
| Printer test   | branch agent → Hardware              | receipt / QR / barcode / Arabic, one proof each, USB or Network |
| Scanner test   | branch agent → Hardware              | keystroke log; "no Enter suffix" ≠ "not found"                  |
| ETA stub       | `apps/branch-agent/src/main/eta.ts`  | maps the document, **logs it, sends nothing**                   |

### Migrations

`0014`-`0036` unchanged in shape; **no new migration**. Two existing files were corrected
(see _Fixed_) — both are functions and constraints, never a table the earlier phases own.

### Branch Agent schema

SQLite **migration 2** adds two columns: `sales.eta_status` and
`device_state.eta_enabled`. It is applied with a per-column guard, because SQLite has no
`ADD COLUMN IF NOT EXISTS` and re-running must not throw.

## Gates on this branch

```
typecheck     13/13, 0 errors
lint          13/13, 0 warnings
build         4/4 (admin, store, branch-agent, server-agent)
test:core     150 passed
test:db       89/89 assertions (invariants 13 · rls 17 · transactions 59)
test:api      432 passed, 30 files
server-agent  16 passed
branch-agent  57 passed
admin         11 passed
```

## Review notes

- **A backup is never rotated on failure.** A failed `pg_dump` leaves yesterday's dump
  alone; deleting it because today's attempt failed is the one mistake a shop cannot
  recover from. Dumps are written to `.partial` and renamed only on success.
- **The dashboard is loopback-only on purpose.** It reports operational truth about the
  company database, and a shop's wifi is shared with customers. It has no SQL input, no
  path input and no connection string input.
- **The archive is immutable.** Inventory is the sum of movements _before the window's
  end_, so re-running last week's export produces the same file rather than today's stock.
- **The ETA stub sends nothing.** No endpoint, no token, no certificate. The toggle is off
  by default and the screens say so in as many words — a shop that believes its invoices
  are filed when they are not is the worst outcome this feature can cause.
- **A tax-rail failure cannot void a sale.** `sendInvoiceToETA` answers, never throws.
- **Scanning the same code twice is a stock question, not a scanner question.** The
  diagnostics screen calls the real `/api/scan` lookup, so the test proves the actual path.

## Fixed while verifying this branch

Four defects that the local gates surfaced once they ran the full sequence:

1. `current_role_code()` read a singular `role` claim no token carries — `is_sys_admin()`
   was always false, so every `is_owner() OR is_sys_admin()` policy refused a company-wide
   principal; and `NULL` for an empty `roles` array made `NOT NULL` in `users_select`
   filter the row, breaking the user reload during refresh.
2. `0029` named `PICKED_UP` without adding it to the enum, so
   `trg_online_order_state_guard` failed to parse on **every** `online_orders` update.
3. The seed inserted a same-phone twin before setting `duplicate_of`, which the partial
   unique index from `0014` rejects.
4. `fn_cancel_online_order` posted a **positive** `ORDER_RETURN` for a SHIPPED order that
   had never left stock — it invented stock. Only delivery is a fact, so cancelling an
   in-flight order now posts nothing.

## CI

Both Next.js apps moved from `next/font/google` to `next/font/local` over `@fontsource/*`
(D-87). The google loader fetched from `fonts.gstatic.com` at build time, and on the runner
that returned `null`, which is the `loader.js` `Cannot read properties of null (reading
'1')` crash. A build is now reproducible with no network.

## Not in this release

Final polish, production hardening and the real ETA submission are Phase 11 (`v0.11.0`).
