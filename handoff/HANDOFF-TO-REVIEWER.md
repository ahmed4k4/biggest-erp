<!-- updated: 2026-12-08T00:00:00+02:00 -->

# HANDOFF TO REVIEWER â€” Phase 10

**Status: Phase 10 (Server Agent & Hardware) is complete on `develop` and
`release/v0.10.0`. `v0.9.0` was released (`main` = `f424c52`). The Phase-10 release PR
awaits a human squash-merge â€” QUESTIONS Q12.**

---

## PHASE 10 â€” the Head Office service and the hardware screens

### 1. State

| Field             | Value                                                               |
| ----------------- | ------------------------------------------------------------------- |
| phase             | 10 â€” server agent & hardware: **COMPLETE**                          |
| branch            | `develop` `00168ee` آ· `main` = `f424c52` = tag **`v0.9.0`**         |
| release branch    | `release/v0.10.0` = `a5b519e`, pushed; all 13 packages at `0.10.0`   |
| last completed    | D â€” handoff refresh + zips                                          |
| next item         | Prompt #14 â€” Phase 11 (Final Polish & Production)                   |
| blocked_by        | nothing on the code path; the `v0.10.0` merge awaits a human        |
| safe_to_resume_at | `apps/server-agent/`; migrations end at **`0036`**                  |

**Verified:** typecheck **13/13** آ· lint **13/13** آ· build **4/4** آ· test:core 150 آ·
 test:db **89/89** آ· test:api **432** آ· **server-agent 16** آ· **branch-agent 57** آ·
 admin 11.

### 1a. Read this first

Three things changed behaviour rather than only adding code, and a reviewer should
look at them before anything else:

1. **`current_role_code()` was wrong** (fixed). It read a singular `role` claim no token
   carries, so `is_sys_admin()` was always false. Any policy written
   `is_owner() OR is_sys_admin()` refused a company-wide principal; the API suite caught
   it once the role fix landed. It also answered `NULL` for an empty `roles` array, and
   `NOT NULL` inside `users_select` filters the row â€” which broke the user reload during
   token refresh.
2. **`fn_cancel_online_order` invented stock** (fixed). It posted a **positive**
   `ORDER_RETURN` for a SHIPPED order, but shipping deliberately never takes stock out â€”
   only delivery does. Cancelling an in-flight order now posts nothing. Two assertions
   that encoded the old behaviour were rewritten to assert the invariant.
3. **`0029` named an enum label it never added** (fixed). `PICKED_UP` was referenced by
   `trg_online_order_state_guard`, so the trigger failed to **parse** on every update of
   `online_orders` â€” not only on a pickup. The value is added one migration earlier.

A Node service for the Head Office PC (`apps/server-agent`) that does the three things a
Worker cannot, plus a diagnostics mode on the till.

| Piece          | Where                                | What it does                                                       |
| -------------- | ------------------------------------ | ------------------------------------------------------------------ |
| Backups        | `server-agent/src/backup.ts`         | `pg_dump -Fc` nightly → `daily` 7 / `weekly` 4 / `monthly` 12       |
| Retention      | `server-agent/src/backup.ts`         | pure `planRotation`; **never rotates on failure**                  |
| Excel archive  | `server-agent/src/excel.ts`          | streaming `.xlsx`, `archive/YYYY/YYYY-MM/week-WW/`                 |
| Row sources    | `server-agent/src/reports.ts`        | paged cursor, parameterised; stock as at the window's end           |
| Scheduler      | `server-agent/src/scheduler.ts`      | two cron jobs, injected; a failure does not stop the clock          |
| Dashboard      | `server-agent/src/dashboard.ts`      | `127.0.0.1:4001`; last run, disk, pools, two connection lights       |
| Printer test   | `branch-agent/.../PrinterDiagnostics.tsx` | one proof per capability: receipt / QR / barcode / Arabic      |
| Scanner test   | `branch-agent/.../ScannerDiagnostics.tsx` | keystroke log; "no Enter suffix" ≠ "not found"                   |
| ETA stub       | `branch-agent/src/main/eta.ts`       | maps the document, **logs it, sends nothing**                      |
| SQLite v2      | `branch-agent/src/db/migrate.ts`     | `sales.eta_status`, `device_state.eta_enabled`                      |

### 3. Fixed this session

| Symptom                                                | Cause                                                                | Now                                                |
| ------------------------------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------- |
| CI red on `@biggest/server-agent`                      | placeholder package: no build script, no entry point                  | a real service with an esbuild bundle               |
| `Cannot read properties of null (reading '1')` in the font loader | `next/font/google` fetch returned `null` on the runner    | `next/font/local` over `@fontsource/*` (D-87)        |
| `is_sys_admin()` always false                          | `current_role_code()` read a `role` key no token has                  | reads the `roles` array, `''` when empty             |
| refresh could not reload the user                      | `NOT NULL` inside `users_select` filtered the row                     | `current_role_code()` returns `''`, not `NULL`       |
| every `online_orders` update failed                    | `0029` named `PICKED_UP` without adding it to the enum                | added in `0028`, one file before the guard           |
| seed failed on `customers_company_phone_uq`            | twin inserted before `duplicate_of` was set                           | the mark travels with the insert                     |
| cancelling a SHIPPED order added stock                 | a positive `ORDER_RETURN` for stock shipping never took               | posts nothing; the promise was never a fact          |

The last two are behaviour changes: two assertions that encoded the old behaviour were
rewritten to assert the invariant, and the reviewer should read `git show 81fc5da`.

### 4. Security review (Phase 10)

| Check                                                        | Result                                                                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Server Agent: local only, no hardcoded secrets**        | **Clean.** Listens on `127.0.0.1` only. `DATABASE_URL` and `PG_DUMP_PATH` come from the environment and have **no default** — the service refuses to start without a connection string rather than guessing. No secret is compiled into `dist/`. |
| **B. Hardware screens expose no raw SQL or tokens**          | **Clean.** The diagnostics routes take a closed sample set (`receipt`/`qr`/`barcode`/`arabic`), a USB/Network label, a scan code and a boolean toggle. No route accepts SQL, a file path, a hostname or a connection string, and the scanner answer carries a product *name* and stock figure, never a row. |
| **C. ETA stub sends nothing to the internet**                | **Confirmed.** `eta.ts` contains no endpoint, no `fetch`, no token and no certificate. `deliver()` logs the document and returns; the toggle is off by default. A test asserts `console.log` is not called at all when the toggle is off. |
| D. Can the dashboard be reached from the shop's wifi?        | **No.** Bound to `127.0.0.1` explicitly (`hostname` is passed, not defaulted).                                                               |
| E. Can a failed backup destroy yesterday's good dump?         | **No.** Dumps are written to `.partial`, renamed only on a successful non-zero-length exit, and rotation runs only after a success.          |
| F. Does a tax-rail failure void a paid sale?                  | **No.** `sendInvoiceToETA` answers (`null`/`STUBBED`/`FAILED`), never throws; the status is written inside the sale's own transaction.        |

### 5. What is deliberately NOT here (Phase 11)

- **The real ETA submission** — needs a client id/secret, a signing certificate and a
  sandbox round. Phase 11 replaces one function body (`deliver`).
- **A Windows Service installer** — the README documents NSSM/`sc.exe`; the code provides
  what a wrapper cannot: clean shutdown on `SIGINT`/`SIGTERM`.
- **Adobe/PDF receipts, label printing from the Server Agent** — the print bridge is still
  the till's.

### 6. Resume point

`develop` `00168ee`; `release/v0.10.0` `a5b519e` open as **Q12**. After the squash-merge:
tag `v0.10.0` on `main`, back-merge, cut `release/v0.11.0`, then prompt #14.
