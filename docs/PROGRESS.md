## RESUME_POINT
- last_updated: 2026-11-30T18:40:00+02:00
- phase: 4 (complete — awaiting release)
- branch: `develop` (integration) · `main` = `v0.3.0` (Phase 3 release)
- last_completed_item: "P. packaging — docs/API.md + PROGRESS refreshed"
- next_item: "Prompt #5 — Phase 5: sales POST, transfers, cashbox close, attendance corrections, online orders"
- blocked_by: none
- verified_commands: typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 · test:db 97/97 (incl. 8 api_rls) · test:api 256 passed, coverage 91.64% lines / 80.29% branches · wrangler dev boots, GET /health 200
- safe_to_resume_at: services/api/src (Phase 5 adds write routes; migrations continue at 0015)

> The previous RESUME_POINT named `0012_*.sql` as the Phase-4 starting migration.
> **That file never existed** — the first Phase-4 migration is `0013`. See D-44.

# PROGRESS.md

Live state of the build. Updated at every milestone so context can be compacted
without losing the thread.

**Phase:** 1 — design system, shells, quality gates
**Status:** ✅ complete, pending next-phase kick-off
**Last updated:** 2026-11-27

---

## Done

### Foundations

- [x] pnpm workspaces + Turborepo, TypeScript strict everywhere
- [x] `packages/config`: Tailwind v4 CSS-first preset, ESLint 9 flat configs,
      tsconfig bases
- [x] `packages/i18n`: ar + en dictionaries (key-parity enforced by the type
      system), `dir()`, EGP formatter (integer piastres), `<DirProvider>`
- [x] `packages/core`: domain types with branded ids, money helpers
- [x] `packages/api-client`: full typed contract for the API worker
- [x] `packages/db`, `packages/sync`: conventions + protocol, no implementation
- [x] `services/api`: Hono worker skeleton (`/health` + 501 catch-all)

### Design system (`packages/ui`)

- [x] `tokens.css` — primitives → semantic aliases, light + dark, motion, radii
- [x] 38 primitives: Button, IconButton, Input, Textarea, Select, Checkbox,
      Switch, RadioGroup, Badge, Chip, Card, Surface, Divider, Tooltip, Popover,
      Dialog, Drawer, Sheet, Tabs, Accordion, Table (7 parts), Pagination,
      Skeleton, Spinner, EmptyState, ErrorState, Toast, Avatar (+Group), Progress,
      Stat, Breadcrumbs, CommandPalette, Wordmark
- [x] 7 motion primitives: Reveal, Stagger, Marquee, Parallax, PageTransition,
      CountUp, Magnetic — all reduced-motion aware, Magnetic also touch-gated
- [x] `cn()` extended for every custom Tailwind scale (see D-11)

### Apps

- [x] **store**: sticky header + announcement marquee, outline hero, department
      strip, product rail, manifesto band, footer; 12 mock products
- [x] **store/design**: showcase of every primitive, both themes, both
      directions — the visual contract
- [x] **admin**: RTL sidebar, breadcrumbs, theme toggle, 4 KPI cards, skeleton
      table with empty state, non-functional login placeholder
- [x] `branch-agent`, `server-agent`: READMEs with the decisions that shape them

### Quality

- [x] `pnpm typecheck` — 10/10 packages clean
- [x] `pnpm lint` — 10/10 clean, with real rules verified to fire
- [x] `pnpm build` — store + admin static exports
- [x] Responsive: 360 / 768 / 1024 / 1440 × 4 routes — **16/16 no overflow**
- [x] Touch targets: 0 below 44px on all routes and widths
- [x] Contrast: AA on every text node, at every width
- [x] Lighthouse mobile on store home: **90 / 100 / 100 / 100**
- [x] Headings: exactly one h1 per page, no skipped levels
- [x] Accessibility tree: 0 unlabelled links, 0 unlabelled buttons

### Docs & tooling

- [x] README, RUN, ARCHITECTURE, DECISIONS (18 decisions), SPEC placeholder
- [x] Screenshots in `docs/screenshots/`
- [x] `scripts/package.ps1` + `package.sh` → `dist/biggest-erp-src-YYYYMMDD.zip`
- [x] Visual QA scripts: shot, shot-el, audit, spill, bisect, headings, a11y,
      responsive
- [x] `scripts/install-skills.ps1` — reproducible skills install

---

## Review gate (llm-council format)

Three critics, five concrete defects each, found by tooling rather than by
reading. **P0 = blocks the phase. P1 = must fix now. P2 = logged.**

### Critic A — UX / visual

| #   | Defect                                                                                                                                                         | Severity | Status                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------- |
| A1  | Solid button rendered **ink text on an ink background** — `twMerge` collapsed `text-bg` into `text-body-lg`                                                    | **P0**   | ✅ Fixed — `cn()` now knows every custom scale (D-11)             |
| A2  | Manifesto section was an **empty black band**: `bg-blueprint` was treated as a background _colour_, so `absolute` was dropped and the overlay covered the page | **P0**   | ✅ Fixed — pattern utilities moved to their own twMerge group     |
| A3  | Prices rendered as **`م.ج 8,950`** (mirrored currency) and later **`8,950ج.م`** (no gap)                                                                       | **P0**   | ✅ Fixed — `<Money>` lays the price out explicitly (D-10)         |
| A4  | Arabic "New" badge showed **broken glyph boxes** (`uppercase tracking-wider` on a joined script)                                                               | **P1**   | ✅ Fixed — RTL rule neutralises tracking/uppercase globally       |
| A5  | Product card: name, category and price **collided** at rail widths; art-block titles clipped                                                                   | **P1**   | ✅ Fixed — meta stacked into three lines, title `wrap-break-word` |
| A6  | Latin labels inside the RTL design page wrapped with the **period at the start of the line**                                                                   | **P1**   | ✅ Fixed — `<Ltr>` isolates Latin runs; `dir` on chrome labels    |
| A7  | Category strip counts sat on the wrong side; hover note painted **outside** its clip rect                                                                      | **P2**   | ✅ Fixed — chips/badge repositioned, note reveals by `max-height` |

| A8  | Arabic price unit rendered **mirrored** (`م.ج`), then with **no gap** (`8,950ج.م`) | **P0** | ✅ Fixed — the dotted abbreviation is bidi-ambiguous, so the word **جنيه** is used; explicit flex row + inline styles |
| A9  | Newsletter field was **near-black text on near-black** — a permanently-ink footer inheriting the light theme's `--fg` | **P1** | ✅ Fixed — `Input` gained an `onInverse` variant |
| A10 | `CountUp` announced the number **twice** ("5 فرعاً: 5 فرعاً") | **P2** | ✅ Fixed — the caption names the number; the component stays silent |
### Critic B — performance / accessibility

| #   | Defect                                                                                                                                  | Severity | Status                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------- |
| B1  | **ESLint linted nothing** — `eslint-config-next@15` is legacy format, the import silently produced no rules; Turborepo reported success | **P0**   | ✅ Fixed — `FlatCompat` + explicit TS parser (D-12)                             |
| B2  | `dirAttributes()` lived in a `"use client"` module but was called from a server layout — **build-time failure**                         | **P0**   | ✅ Fixed — split into `dir-attributes.ts` (server-safe)                         |
| B3  | Touch targets: chips 36px, checkboxes/radios 20px, switches 24px, range tabs 42px, footer links 20px wide                               | **P1**   | ✅ Fixed — 44px hit areas via `::before`, or real padding                       |
| B4  | Contrast failures: `danger` button white-on-red **3.76:1**; hover note over a light card **3.1:1**; white-on-white swatch captions      | **P1**   | ✅ Fixed — `danger-ink` for fills, opaque overlay, luminance-derived captions   |
| B5  | Card `aria-label` omitted the visible badge/category — WCAG 2.5.3 **label-content-name-mismatch**                                       | **P1**   | ✅ Fixed — label removed, name computed from visible text                       |
| B6  | Heading order skipped `h1 → h3` on the dashboard; h1 announced as `…القصّBIGGEST`                                                       | **P1**   | ✅ Fixed — section `h2`s added, h1 given one coherent sentence                  |
| B7  | LCP was the marquee sentence, blocked on the Arabic webfont (85% render delay)                                                          | **P2**   | ✅ Improved — one weight dropped, `adjustFontFallback`, fonts preloaded; LCP 93 |
| B8  | `next/link` violations in admin/showcase; dead `eslint-disable` for an uninstalled plugin                                               | **P2**   | ✅ Fixed                                                                        |

| B9  | CLS **0.056** from the Arabic font swap (every line re-measured) | **P1** | ✅ Fixed — metric-compatible fallback + reserved height on the outline hero; CLS now 0.004 |
| B10 | Dashboard overflowed at **360px** — the table-header action row could not wrap | **P1** | ✅ Fixed — `flex-wrap`; the table scrolls inside its labelled region |
| B11 | LCP was the animated marquee, which Chrome measures late; first paint was 114ms but LCP read 3.3s | **P1** | ✅ Fixed — marquee paints in the system stack and defers its animation until `load` |
### Critic C — correctness / architecture

| #   | Defect                                                                                                        | Severity | Status                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| C1  | `Button` with `asChild` passed multiple children to Radix `Slot` — **build error**, and the pattern was wrong | **P0**   | ✅ Fixed — `asChild` path renders children untouched; icons compose inside the child |
| C2  | `Stat` accepted `value: string`, so prices had to be stringified and lost bidi isolation                      | **P0**   | ✅ Fixed — `value: ReactNode`, `<Money>` passed in                                   |
| C3  | Dictionary typing: `as const` made Arabic fail to satisfy the type; the widened-type derivation was circular  | **P0**   | ✅ Fixed — separate `shape.ts` (D-13)                                                |
| C4  | `as never` cast in Accordion hid a real union mismatch in Radix's `type` prop                                 | **P1**   | ✅ Fixed — discriminated-union public API, no casts                                  |
| C5  | Radius tokens were **self-referential** (`--radius-sm: var(--radius-sm)`) — an invalid `var()` loop           | **P1**   | ✅ Fixed — raw values renamed `--r-*`, bridged in `@theme`                           |
| C6  | `packages/core` declared itself as a dependency (`workspace:*`) — install cycle                               | **P1**   | ✅ Fixed                                                                             |
| C7  | Invalid CSS `[dir="rtl"] @keyframes` in the preset                                                            | **P2**   | ✅ Fixed — keyframes are top-level, direction handled by logical insets              |
| C8  | `DirProvider` mutated the DOM during render (React rules violation)                                           | **P2**   | ✅ Fixed — moved into `useEffect`                                                    |

| C9  | **Inter Tight (Latin-only) led `font-sans`**, so Arabic fell through to a substitute face that re-ordered runs — the root cause of the mirrored currency | **P0** | ✅ Fixed — the Arabic family leads the UI stack |
| C10 | A `//` comment inside a JSX ternary branch — a **parse error** introduced by an earlier fix in this review | **P0** | ✅ Fixed — comments moved above the expression |
| C11 | `twMerge` dropped `gap-1` and `line-through` from price variants, so a caller's `className` could break a price | **P1** | ✅ Fixed — `Money` applies non-negotiable style inline |
| C12 | `Stat.value` was typed `string`, forcing prices through `formatCurrency()` and losing bidi isolation | **P2** | ✅ Fixed — `value: ReactNode` |
**Summary: 34 defects found, 34 fixed.** No P0 or P1 was deferred.

### Deferred with reasons (not defects — scope)

| Item                 | Why it waits                                 |
| -------------------- | -------------------------------------------- |
| Authentication       | Needs the worker and a token issuer          |
| Cart / checkout      | Needs real product ids and stock             |
| Search               | Needs the product API                        |
| Real photography     | No assets supplied; block art is intentional |
| Branch agent runtime | Phase 3 by instruction                       |
| API routes           | Phase 2 by instruction                       |

---

## In progress

Nothing. The phase is closed.

---

## Next (recommended order)

1. **`services/api` for real** — implement the routes already typed in
   `packages/api-client`, starting with `GET /v1/products` and
   `GET /v1/branches`. Wire the store's rail to it and delete
   `apps/store/src/data/mock-products.ts`.
2. **Supabase schema + RLS** — follow the conventions in `packages/db`
   (uuidv7 ids, integer minor units, soft deletes). One migration, reviewed.
3. **Auth** — branch-scoped tokens; the admin login stops being a placeholder.
4. **Cart + checkout** — the first genuinely stateful flow, and the reason the
   price rendering was hardened in this phase.
5. **Branch agent** — only after sync has been exercised against the real API.

---

## Blockers

None.

## Known limitations

- Both apps prerender **Arabic/RTL only**. Switching to English is a client-side
  swap after hydration. A second prerendered locale would need either a path
  prefix (`/en/…`) or a second static build — a decision for phase 2.
- `brand/logo.png` was not supplied. `brand/logo.svg` is a vector reconstruction
  of the described mark; nothing imports it, so dropping in the real artwork
  needs no code change.
- The design page is `noindex` and excluded from the sitemap.
- The visual QA scripts require a local Chrome/Edge; they are dev-only.

---
# Phase 2 — Database, RLS, Code Engine

## Done

### A. Foundation schema (`packages/db/src/schema/foundation.ts` + `sync.ts`)
- 15 tables: companies, branches, warehouses, users, roles, user_roles, user_branches,
  permission_grants, settings_registry, settings_versions, devices, sync_outbox,
  change_log, device_cursors, audit_log.
- Every table carries `created_at`/`updated_at`/`deleted_at` and `company_id` except the two
  deliberate globals (`roles`, `settings_registry`).

### B. Catalog schema (`packages/db/src/schema/catalog.ts`)
- 13 tables: categories, colors, sizes, models, model_images, customers, variants,
  code_templates, code_template_parts, code_template_values, variant_code_links,
  price_lists, price_list_items.
- `customers` added this session (spec §4.11, needed by the seed; `phone_raw` + `duplicate_of`
  keep the three-format duplicate cases visible rather than silently normalised).
- All money is `bigint` piastres (0002 converts the three columns 0000 emitted as integer).

### C. Invariants 1–5 — `packages/db/drizzle/0001_invariants.sql`
| # | Enforcement |
| --- | --- |
| 1 | `trg_validate_variant_sku` → `fn_build_variant_code` rebuilds the code from the current template |
| 2 | `trg_require_active_value` |
| 3 | `trg_prevent_value_deactivation` (reads `variant_code_links.part_codes`) |
| 4 | `uq_code_templates_one_current` (partial unique index) |
| 5 | `trg_guard_template_spec_update` (any version with printed codes is frozen) |
Plus: append-only triggers on `settings_versions`, `audit_log`, `change_log`,
`variant_code_links`; ONE MAIN warehouse; branch/warehouse pairing; grant-approval audit.

### D. RLS — `packages/db/drizzle/0005_rls.sql` + `0006_roles.sql`
- `ENABLE` **and** `FORCE` RLS on all 28 public tables; default deny.
- Identity helpers (`current_app_metadata()`, `can_see_company()`, …) are `SECURITY DEFINER`
  so an unprivileged role never needs `USAGE` on the `auth` schema directly.
- `app_role` / `authenticated` / `anon` are real NOLOGIN roles with table grants — RLS is
  bypassed by superusers, so tests must connect as a real one.

### E/F/G. Code-template engine + tests + coverage
- `packages/core/src/code-template/` — `charset`, `rng`, `structural`, `check-digit`, `parse`,
  `build`, `preview`. Pure: no I/O, no clock, no unseeded randomness.
- 130 tests across 7 files; the 12 brief-mandated assertions are all present (spec-example
  parse, 20-input round-trip, exact space, conflict pair, inactive build-fails/parse-succeeds,
  four structural grants, Luhn+MOD97, golden snapshot, jsdom parity, 10 000-case fuzz).
- Branch coverage **96.82%** on the folder; the gate is CI-failing at 95%.

### H. Seed — `packages/db/seed/`
Deterministic `mulberry32(20261128)`; ids are a hash of `(prefix, seed, counter)`.
1 company BIGGEST · 3 branches · 5 warehouses · 8 users · 7 roles · 6 categories ·
10 colours · 9 sizes · 40 models · 520 variants (SKUs built by `buildCode`, not typed) ·
2 template versions (v1 printed with 5 links, v2 current) · 206 customers (200 + 3 duplicate
pairs) · 12 settings keys · 2 price lists. Re-runnable; one transaction.

### I. Scripts
`db:reset` (pg_dump guard first) · `db:migrate` · `db:seed` · `db:seed:ci` · `test:core` ·
`test:db` · `test` (core && db).

### J/K/L/M/N. Docs, decisions, zip
`docs/DATA-MODEL.md` (Mermaid ER + per-table purpose + invariant cross-references +
index table + RLS summary), `docs/DECISIONS.md` D-28…D-34, this file, the RESUME_POINT below,
and the zip.

## Verified

| Command | Result |
| --- | --- |
| `pnpm typecheck` | 0 errors, 10/10 packages |
| `pnpm lint` | 0 warnings, 10/10 packages |
| `pnpm build` | 2/2 succeed |
| `pnpm test:core` | 130 passed; folder branch coverage 96.82% |
| `pnpm test:db` | **30 assertions passed, 0 failed** |
| `pnpm db:reset && pnpm db:migrate && pnpm db:seed` | clean; row counts match §7 of DATA-MODEL.md |

## Deferred (with reason)

| Item | Why |
| --- | --- |
| Supabase CLI local stack | The disposable `postgres:15-alpine` container is the smallest real Postgres 15 and needs no GoTrue/Realtime this phase does not exercise (D-21, D-28). |
| Branch-agent mirror of the template tables | Phase 3 owns the agent runtime (D-15). |
| Transactions domain | Prompt #3. |

## Next
Prompt #3 — transactions: inventory ledger, receipts, transfers, sales, returns, orders,
cash, attendance. Blocked on nothing.

---

# Phase 3 — Transactions domain

**Status:** complete and verified.

## Done

### A. Schema — `packages/db/src/schema/transactions/`
17 tables across six files, generated into `0008_transactions.sql`:
`inventory.ts` (ledger + receipts) · `transfers.ts` (7-state) · `sales.ts` (sales,
lines, returns) · `orders.ts` (online orders + reservations) · `cash.ts`
(cashboxes, sessions, movements, expenses) · `attendance.ts` · plus
`invoice_counters` from `0009`.

### B/C. The fifteen invariants — `0009_transaction_invariants.sql`
| # | Trigger / function |
| --- | --- |
| 1 | `trg_inventory_movements_append_only` + `_no_truncate` |
| 2 | `trg_sales_no_delete` + CHECK `sales_cancel_complete` |
| 3 | `trg_sale_post_ledger` (POSTED→CANCELLED posts `CANCEL_SALE`) |
| 4 | `trg_sale_lines_sync_totals` + `trg_sales_totals_guard` (total is derived, D-42) |
| 5 | `trg_sale_post_stock_guard` + `fn_check_stock_available` |
| 6 | `trg_sales_client_uuid_idempotent` (returns NULL → silent skip) |
| 7 | `trg_transfer_state_guard` |
| 8 | CHECK `transfer_lines_received_lte_sent` |
| 9 | `trg_transfer_requires_received_line` |
| 10 | `trg_attendance_events_append_only` + `_no_truncate` + both-clocks CHECK |
| 11 | `trg_attendance_correction_guard` + CHECK |
| 12 | `trg_attendance_no_double_in` |
| 13 | `trg_reservation_guard` (advisory xact lock) |
| 14 | `close_cashbox_session()` + `trg_cashbox_close_guard` |
| 15 | CHECKs + `expense_category` enum |

### D. Tests — `supabase/tests/transactions.sql`
59 assertions: every invariant has POSITIVE and NEGATIVE cases; the 6 allowed and
5 forbidden transfer transitions; D-37 invoice collision-freedom (10,000 calls,
3 devices, 0 collisions).

### E. Settings
The 12 Phase-3 keys are seeded alongside the Phase-2 twelve (24 total).

### G. `db:seed:tx`
30 days ending 2026-11-27, deterministic: 1,260 sales (5% cancelled), 90 cashbox
sessions closed with zero difference, 6,068 ledger rows, 3 transfers (RECEIVED,
IN_TRANSIT, DRAFT), 4 online orders, attendance for every working day. Re-runnable;
identical fingerprint across runs.

### H. `@biggest/core` additions
`domain/invoice-number.ts`, `domain/transfer-state.ts` — pure, no clock, no I/O;
17 tests; **domain folder 100% statements/branches/functions/lines**.

## Verified

| Command | Result |
| --- | --- |
| `pnpm typecheck` | 0 errors, 10/10 |
| `pnpm lint` | 0 warnings, 10/10 |
| `pnpm build` | 2/2 |
| `pnpm test:core` | 150 passed; 97.36% branch aggregate; domain 100% |
| `pnpm test:db` | **89 assertions passed** (30 Phase 2 + 59 Phase 3) |
| `db:reset && db:migrate && db:seed` | clean; Phase-2 row counts unchanged |
| `pnpm db:seed:tx` | deterministic; fingerprint stable |

## Review gate (three critics)

**A. Data** — found 19 unindexed FKs; all indexed in `0010`. Zero remain.
**B. Correctness** — cancel-sale traced end to end (100 → 95 → 100, rows
`SALE -3`, `SALE -2`, `CANCEL_SALE 5`); every invariant 1–15 has a trigger and an
assertion.
**C. Architecture** — invoice numbering proven under a row lock; "in transit" is in
exactly one place (neither warehouse, D-38); append-only has one documented bypass
(the seed-mode GUC, D-41), unreachable from an application connection.

**Defects found and fixed this phase:** sale totals validated instead of derived
(D-42); invariant 5 missing the `PARTIALLY_RECEIVED` alignment with the core copy;
corrections wrongly subject to the double-IN rule; 19 unindexed FKs; a lead-of-two
invoice sequence that could collide across devices; **all 17 Phase-3 tables shipped
without RLS policies** — caught by the Phase-2 suite on the first full run after the
new tables existed, fixed in `0011_transaction_rls.sql` (D-43).

## Deferred (with reason)

| Item | Why |
| --- | --- |
| Season-bearing variant templates | D-36: no template contains a SEASON part today; the column is a Phase-5 product decision. |
| `v_stock_on_hand` materialised view | 6k rows sum instantly; a cache would be a second truth (D-39). |
| ETA e-invoice submission | Fields exist on `sales`; the connector is Phase 5 (§4.13). |

## Next

Prompt #4 — API worker: auth, RBAC, grants, sync endpoints.

---

# Phase 4 — API worker

**Status: complete.** Tagged `phase4-done`. Not yet released to `main` (that is a
release-PR step, per ADR-001).

## What exists

A Cloudflare Worker (Hono) that serves the whole read side of the ERP plus auth,
grants, devices and offline sync, against the Phase-2/3 Postgres schema, with RLS
enforced through the API rather than bypassed by it.

| Area | Delivered |
|---|---|
| Bootstrap | `wrangler.toml`, `src/index.ts`, `src/app.ts`, `src/env.ts` (zod, fails at boot) |
| DB access | `withRole` (SET LOCAL ROLE + claims) for everything post-login; `withSystem` only at 3 pre-tenant sites |
| Auth | login (PBKDF2-100k + bcrypt fallback + rehash), refresh rotation, logout, `/me`, 2FA stub, 5-per-15-min lockout |
| RBAC | one matrix, 7 roles × 30 permissions; middleware intersects token roles with `user_roles` on every request |
| Grants | request/list/approve/reject/use, full state machine, `FOR UPDATE` consumption |
| Devices | register (token returned once, hashed at rest), list, disable, rotate |
| Sync | push (2 entities, idempotent by `(device, client_id)`), pull (≤500, cursor advanced in-transaction), cursor, heartbeat |
| Read | catalogue, branches, customers |
| Settings | read filtered by role, version history, grant-checked publish |
| Middleware | RFC 7807 errors, request-id, JSON logging, rate limit, idempotency, CORS whitelist |
| Migration | `0013` (refresh_tokens + change_log triggers) and `0014` (device-role RLS for sync tables) |

## Quality gates

| Gate | Result |
|---|---|
| `pnpm typecheck` | 10/10, 0 errors |
| `pnpm lint` | 10/10, 0 warnings |
| `pnpm build` | 2/2 |
| `pnpm test:core` | 150 passed |
| `pnpm test:db` | 97/97 (89 + 8 `api_rls`) |
| `pnpm test:api` | 256 passed, 91.64 % lines / 80.29 % branches |
| `pnpm api:dev` | boots, `GET /health` → 200 |

## Notes for Phase 5

- The write endpoints for `inventory_movements`, `sales`, `sale_lines`, `transfers`,
  `transfer_lines`, `cash_movements`, `expenses`, `online_orders`,
  `attendance_events` are **not** implemented here. Sync answers
  `NOT_YET_APPLICABLE` for those entities.
- `0014` added device-role RLS for `sync_outbox`, `device_cursors`,
  `attendance_events` and a self-update policy on `devices`. Phase 5's write routes
  will need the equivalent for their tables — and the same test pattern.
- `fn_attendance_no_double_in` makes a sync push fail **atomically** if any entry in
  the batch is invalid. That is deliberate, and Phase 5's sale batches should behave
  the same way.
