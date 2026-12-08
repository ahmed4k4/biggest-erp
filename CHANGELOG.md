# Changelog

All notable changes to this project. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-08 — Final release: verified, documented, ready

The first version with no placeholder package, no known broken gate and no undocumented
operational step. No new business logic: this release is the end-to-end proof, the
production documentation and the security audit.

### Added
- **A full-loop E2E script** (`scripts/e2e-full-loop.mjs`) that drives the real system:
  admin login → new model + variant → stock receipt → transfer to the branch → branch
  pull → local sale → branch push → the sale visible in the admin dashboard → the Server
  Agent's Excel archive. Each step asserts the database, and the run proves the two
  halves (cloud API and offline till) are the same system rather than two products.
- **`README.md`** — architecture, prerequisites, quick start, repository layout.
- **`docs/DEPLOYMENT.md`** — Supabase, Cloudflare (R2, KV, secrets, Workers, Pages),
  the Branch Agent installer and the Server Agent service, in order, with the commands.
- **`docs/USER_MANUAL.md`** — Arabic, for the owner and the cashier: sign in, add a
  model, receive stock, sell, print a report, and what to do when the internet is down.
- **`handoff/RELEASE_NOTES-v1.0.0.md`** — the whole project in one page.

### Fixed
- **A new product could never reach a till.** The change feed carried only the seventeen
  transactional tables, so a model or variant created on the server never arrived at a
  till — the transfer's *stock* synced while the till still refused the sale. `0037`
  attaches the trigger to `models`, `variants`, `colors`, `sizes` and `categories`.
- **No sale could ever sync.** The till's HTTP client never sent `X-Idempotency-Key`,
  which every non-GET requires, so every push was refused with 400. The unit tests
  inject a fake client, which is why this survived eight phases.
- **`api_rls` had never executed.** `test:db` ran before `db:seed` in CI, so the suite
  started from an empty database and died on its first fixture; the 27 assertions are
  now a real gate. Once running, they found that `fn_record_attendance` treated a valid
  head-office device (whose `branch_id` is legitimately NULL) as `SCOPE_VIOLATION`.
- **The seed could not run against migration `0014`.** A duplicate-phone twin was
  inserted before `duplicate_of` was set, so the partial unique index rejected it.
- **The seed set `cashbox.close_requires_zero_diff` to `false`**, while `0022` documents
  and inserts the default as `true`. A from-scratch database therefore accepted every
  cashbox discrepancy, and `cashbox-close.test.ts` failed on its **first** run against a
  fresh seed (it passed on the second only because that test appends a `true` while
  cleaning up). CI would have been red on every clean database.

### Changed
- **Production dependencies carry no critical and no high vulnerability.** `hono`
  4.10.8 → 4.12.25, `zod` 3 → 4.6.6 (verified by 432 API tests), `cross-spawn` → 7.1.1,
  plus `postcss`, `unzipper` and `playwright`. The 36 high / 5 critical that remain are
  **dev-only** and are named in the handoff rather than rounded to zero.
- `.gitignore` excludes `*.dump` and `*.xlsx` — a dump is the whole database in one file.

## [0.10.0] - 2026-12-08 — Phase 10: Server Agent & Hardware

### Added
- **Server Agent** (`apps/server-agent`, D-85) — a Node service for the Head Office PC.
  `pg_dump` runs nightly into `backups/{daily,weekly,monthly}` with 7 / 4 / 12 retention
  per pool, and **never rotates on failure**: losing yesterday's good dump because
  today's attempt failed is the one failure a shop cannot recover from. Each dump is
  written to `.partial` and renamed only on success.
- **Weekly Excel archive** — streaming `exceljs` export of `sales`, `inventory` and
  `transfers` into `archive/YYYY/YYYY-MM/week-WW/{sales,inventory,transfers}_Www.xlsx`.
  Sales are exported one row per line (the pivot is why the file exists), the row
  sources page a cursor so memory stays flat, and inventory is the stock **as at the
  end of the window** so re-running an archive cannot change it.
- **Local dashboard** — one page on `127.0.0.1:4001` (loopback only) showing the last
  backup and archive, disk space against the volume holding the dumps, the three pools
  and the database/API connection states. `POST /api/run/:job` runs the same job the
  scheduler runs, through the same code.
- **Hardware diagnostics** (`apps/branch-agent`, D-86) — a printer screen with one
  labelled proof per capability (receipt columns, QR, CODE128 barcode, Arabic + Latin
  digits) and a USB/Network picker; a scanner screen that shows every keystroke and
  separates *"typed but no Enter suffix"* from *"not found"*; and a settings screen.
- **ETA stub** — `apps/branch-agent/src/main/eta.ts` maps a sale to the document the
  Egyptian Tax Authority will receive and logs it. **Nothing is sent**: no endpoint, no
  token, no certificate. The toggle is off by default, and a tax-rail failure can never
  roll back a paid sale.
- **SQLite migration 2** — `sales.eta_status` and `device_state.eta_enabled`.

### Changed
- **Both Next.js apps use local fonts** (D-87). `next/font/google` fetched from
  `fonts.gstatic.com` at build time and CI failed with
  `Cannot read properties of null (reading '1')` in the font loader; `@fontsource/*`
  ships the same OFL-1.1 files as a dependency and `next/font/local` reads them from
  disk. Same CSS variables, same weights, `display: swap`, no network step.

### Fixed
- `current_role_code()` read a singular `role` claim that no token carries, so
  `is_sys_admin()` / `is_super_admin()` were always false and every
  `is_owner() OR is_sys_admin()` policy refused a company-wide principal. It also
  returned `NULL` for an empty `roles` array, and `NOT NULL` inside `users_select`
  filtered the row — which broke the user reload during token refresh.
- `0029` named the `PICKED_UP` enum label without ever adding it, so
  `trg_online_order_state_guard` failed to parse on **every** update of
  `online_orders`. The value is now added one migration earlier.
- The seed inserted a same-phone twin before marking `duplicate_of`, which the partial
  unique index from `0014` rejects; the mark now travels with the insert.
- `fn_cancel_online_order` posted a **positive** `ORDER_RETURN` for a SHIPPED order
  whose stock shipping had never taken — it invented stock. A reservation is a promise
  and only delivery is a fact, so cancelling an in-flight order posts nothing.

## [0.9.0] - 2026-12-04 - Phase 9: Admin Dashboard

### Added

- **Admin dashboard** (`apps/admin`) connected to the live API. Login with a phone and
  a PIN, a JWT-backed session, and pages for the dashboard, catalogue, inventory,
  sales, customers and settings — all statically exported, all inside the dark/light
  design system with RTL.
- **Report endpoints** (`0036`): `GET /v1/reports/dashboard`, `/reports/sales`,
  `/reports/inventory` and `/reports/sales/:id`, one `SECURITY DEFINER` function each.
  They compute in the database so the figures cannot disagree with the ledger.
- *"The catalogue is read-only"* — the admin shows the code-builder preview from the
  same `@biggest/core` template the Branch Agent uses to derive a SKU, and says so
  plainly instead of offering a form that would 404.

### Changed

- CI no longer pins a pnpm version in `pnpm/action-setup`; it reads
  `packageManager`, which is the version a developer's corepack already uses.

## [0.8.0] - 2026-12-04 - Phase 8: Branch Agent

### Added

- **Branch Agent** (`apps/branch-agent`) — an Electron application that runs the till
  on a cashier's PC and works with **no internet at all**. A branch keeps its own
  SQLite copy of the catalogue, stock and sales, sells offline, and synchronises when
  the connection returns.
- **Local server** — Hono on `127.0.0.1:4000` inside the Electron main process. It
  serves the built UI and the local API; it is bound to loopback, so nothing on the
  network can reach a branch's till.
- **Offline store** (SQLite + Drizzle, `0033`-style mirror) — models, variants,
  categories, customers, warehouses and stock, sales and their lines, the outbox and
  the change log. Migrations run once on first launch.
- **Sync engine** — push the outbox to `POST /v1/sync/push`, pull the change log from
  `GET /v1/sync/pull?cursor=…`, in a 30-second loop in the main process, with the
  status (online/offline, pending count, last cursor) exposed to the UI.
- **POS** — offline PIN login, scanner-driven cart, cash/card checkout that posts a
  sale locally, generates `<branch>-<device>-<seq>`, writes the ledger and queues the
  outbox row in one transaction.
- **Printing** — ESC/POS through `node-thermal-printer`, with a Test Print button.

### Changed

- `withPreTenant` / `withSystem` / `withRole` keep the per-transaction connection rule
  (D-75); the Branch Agent talks to the API through the same sync endpoints the
  devices already used — no new server route is required for it to sell.

### Notes

- A branch that has never synced has an empty catalogue and cannot sell; the agent
  says so plainly instead of failing at the checkout counter.
- No Phase-2…7 table changed. This release is client-side only.

## [0.7.0] - 2026-12-03 - Phase 7: Storefront

### Added

- **Public catalogue reads** (`GET /v1/storefront/categories`, `/models`,
  `/models/:id`) - three `SECURITY DEFINER` functions (`0033`) that resolve the
  tenant from the `app.storefront_company_id` GUC set by the storefront token,
  exactly as `fn_create_online_order` does (D-66). A shopper with no account can
  now browse the catalogue; the token cannot reach any staff route.
- **Storefront application** (`apps/store`) - connected to the live API. Home,
  category, product, cart, checkout and order-success pages, a Zustand cart
  persisted to `localStorage`, a WhatsApp hand-off after checkout, Meta Pixel
  events, and `next/image` throughout.

### Changed

- `apps/store` renders a static shell at build time and hydrates live stock and
  prices on the client, so `output: "export"` is preserved (D-01) while shoppers
  still see current availability.

### Notes

- The catalogue endpoints are read-only and tenant-scoped. No write path, no admin
  data, and no route outside `/v1/storefront/*` accepts the storefront token.
## [0.6.0] — 2026-12-03 — Phase 6: Returns, Reports, Pickup

### Added

- **Returns** (`POST /v1/sales/:id/returns`) — refund part or all of a posted sale.
  The window (`sales.return_window_days`, default 14 days, measured on business
  time), the per-line over-return check and the stock restoration all live in
  `fn_process_return`, because `return_documents` has no Phase-3 guards to fall
  back on. Over-return is impossible: the remaining quantity is read under a lock
  on the sale, so two concurrent partial returns cannot together exceed it.
- **Cashbox report** (`GET /v1/cashbox-sessions/:id/report`) — the whole till
  summary as one JSON document, replacing five queries plus one per movement kind.
  The expected balance is still invariant 14's, not a re-derivation.
- **Store pickup** — `fulfillment_type` (`DELIVERY` | `PICKUP`) and a `PICKED_UP`
  terminal state. Stock converts from reservation to ledger movement exactly once,
  as it does on delivery. `POST /v1/online-orders/:id/pickup`.
- **Per-ASN login limit** — 50 failures per network per 15 minutes, additive to the
  per-IP and per-phone buckets, so a proxy pool rotating both address and phone
  inside one provider is still stopped.

### Changed

- **`withSystem` reduced from 3 call sites to 1.** Recording attendance, looking up
  a refresh token and looking up a login user are now `SECURITY DEFINER` functions
  (`0030`–`0032`) rather than owner-role transactions opened in TypeScript. The
  remaining site is the public storefront token resolver, which has no identity to
  work with.

### Fixed

- **A single bad entry no longer fails the whole sync push.** A domain raise from
  one entry used to escape the loop and return a 400 for the entire batch, so one
  malformed attendance punch took down every good entry beside it. Each entry now
  reports `REJECTED` in place.
- The cashbox report's `expenses_count` returned the aggregated **amount** instead
  of the count; every per-kind figure is now read from the same breakdown array
  the UI renders, so they cannot disagree.
- An ACCOUNTANT, whose `branch_ids` is empty by design, was refused every till
  report; the rule is now per role, not per branch.

### Tests

- 405 API tests (28 files), 114 SQL assertions, 91.8% line coverage.
## [0.5.0] — 2026-12-03 — Phase 5: Sales, Transfers, Orders

### Added

- **Sales** (`POST /v1/sales`) — one `SECURITY DEFINER` orchestrator,
  `fn_post_sale`, validates the caller's tenant and branch scope from the JWT,
  allocates the invoice number *after* every rejection rule (so a refused sale no
  longer burns a number), and lets the Phase-3 triggers derive every total.
  Idempotent on `client_uuid`.
- **Transfers** (`POST /v1/transfers`) — the full `DRAFT → APPROVED → PREPARING →
  IN_TRANSIT → RECEIVED` machine, one orchestrator per transition, with the
  legality table still owned by the Phase-3 guard trigger.
- **Cashbox close** (`POST /v1/cashbox-sessions/:id/close`) — delegates the
  arithmetic to invariant 14 and promotes Phase 3's hard "zero difference" rule to
  the `cashbox.close_requires_zero_diff` policy. The check-then-close sequence takes
  the row lock first, so a retried close replays instead of erroring.
- **Attendance corrections** (`POST /v1/attendance/:id/correct`) — a correction is
  a *new* row pointing at the original, which stays byte-identical (invariant 10).
  Managers correct anything in scope; anyone else only their own same-day punch.
- **Online orders** (`POST /v1/online-orders`, `…/confirm|ship|deliver|cancel`) —
  stock is held as a reservation from `PENDING` and becomes an `inventory_movements`
  row exactly once, at `DELIVERED`. Cancelling a shipped order records
  `ORDER_RETURN`.
- **Storefront token auth** — the public order path has no JWT, so a hashed
  `storefront_tokens` row is resolved server-side into a transaction-local GUC. A
  `company_id` in the request body can only be *rejected*, never used to pick a
  tenant.
- **Per-IP login limit** — 5 failures per address per 15 minutes, additive to the
  per-phone lockout, so one source spraying many phones is stopped.

### Fixed

- **`change_log` leaked other-branch rows to a device.** The policy checked only
  the company, so a device token could read every branch of its tenant. It now
  honours `branch_scope`. The API's own `WHERE` had masked it, and the RLS assertion
  written to catch it had never had branch-scoped rows to read.

### Changed

- `withSystem` (owner-role) call sites: 3 → **4**, the addition being the storefront
  token resolver, which is pre-tenant by definition. Each site is named in the
  decision log.

### Tests

- 361 API tests (24 files), 109 SQL assertions, 91.8% line coverage.

## [0.4.0] — 2026-11-30 — Phase 4: API worker

### Added

- **Hono worker on Cloudflare** (`services/api`) — the whole read side of the ERP
  plus auth, grants, devices and offline sync:
  - **Auth**: login with PBKDF2-SHA256 (100 000 iterations) and bcrypt fallback
    with rehash-on-login; refresh-token rotation; logout; `/me`; 2FA stub;
    5-failures-per-phone-per-15-minutes lockout.
  - **RBAC**: one permission matrix, with roles re-read from the database on
    every request — a demotion takes effect on the next call, not at the next
    refresh.
  - **Grants**: request / list / approve / reject / use, a full state machine,
    and consumption under `SELECT … FOR UPDATE`.
  - **Devices**: register (token returned once, stored only as a SHA-256 hash),
    list, disable, rotate.
  - **Sync**: push (idempotent per device + client id), pull with a bounded page
    size and a cursor advanced in the same transaction as the read, cursor,
    heartbeat.
  - **Read endpoints**: catalogue (models, categories, colours, sizes), branches,
    customers.
  - **Settings**: read filtered by role, version history, grant-checked publish.
  - **Middleware**: RFC 7807 errors with SQLSTATE mapping, request id, structured
    JSON logging, rate limiting, mandatory idempotency keys, CORS allow-list.
- **Migration 0013** — `refresh_tokens` with RLS, and `change_log` population on
  the 13 Phase-3 tables.
- **Migration 0014** — device-role RLS for the sync tables (`sync_outbox`,
  `device_cursors`, `attendance_events`) and a self-update policy on `devices`.
- **256 API integration tests** (91.6 % lines) and **8 RLS-through-API SQL
  assertions**.
- `docs/API.md` — generated endpoint inventory.
- Git flow: `docs/adr/ADR-001-git-flow.md`, `docs/GIT-PROTECTION.md`.

### Fixed

- **P0** — attendance branch authority was taken from the request payload; it now
  comes only from the JWT, and the database policy independently enforces the
  same equality.
- **P0** — RBAC trusted the roles inside the JWT; it now intersects them with a
  live `user_roles` read, so a revoked role stops working immediately.
- **P0** — `sync.ts` was truncated in the previous session; it was rewritten in
  full (all four endpoints, router closed, apply helpers back inside it).
- Owner-role (`withSystem`) access reduced from 13 call sites to 3 audited
  pre-tenant sites.
- Frozen Phase-2/3 SQL restored byte-identical to `phase3-done`.
- i18n: a doubly-encoded `branches…` (visible in the store's search box) is now
  `branches…`.
- `.dev.vars` (real `JWT_SECRET`) was being packaged into the source zip; it is
  now excluded and the packaging step verifies the archive.

### Notes

- Auth hashing deviates from the original argon2id requirement: argon2id cannot
  run inside the Workers CPU budget, and its WASM package takes a different code
  path under Node/vitest — which would mean tests exercising something other than
  what deploys. See D-47.
- Known limitation: the login lockout is per phone, so an attacker rotating phone
  numbers stays under it. A per-ASN bucket is planned (D-50).

## [0.3.0] — 2026-11-28 — Phase 3: transactional ledger

Fifteen database invariants, the transaction RLS suite (89 assertions), and a
deterministic seed. Tag `v0.3.0` = `7144600`.
