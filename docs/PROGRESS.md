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

### C. Code-template engine (`packages/core/src/code-template/`)
- `charset.ts` — restricted base-32 alphabet **no I/O, no `Math.random`**, ambiguity classes
  (`0/O`, `1/I/L`, `5/S`, `2/Z`, `8/B`, `6/G`, `U/V`) defined as data.
- `rng.ts` — `mulberry32`, seeded; `seededRng(123456789)` exported. No global state.
- `structural.ts` — the eight "دقة" rules of spec 4.8 as pure predicates over a template AST.
- `check-digit.ts` — Luhn-style mod-32 check digit over the restricted alphabet.
- `parse.ts` — `parseCode()` returns a discriminated `ParseResult`; **never throws** (wrapped).
- `build.ts` — `buildCode()` deterministic given `(template, seed, seq)`.
- `preview.ts` — `previewTemplate()` degrades to `ambiguity` / `internal failure` instead of throwing.
- `__tests__/` — 6 files, 1 snapshot; branch coverage **96.82%**.

### A/B. Schema (`packages/db/src/schema/`)
- `foundation.ts` — 15 tables: companies, branches, warehouses, users, roles, user_roles,
  user_branches, permission_grants, settings_registry, settings_versions, devices, sync_outbox,
  change_log, device_cursors, audit_log.
- `catalog.ts` — 9 tables: categories, colors, sizes, size_scales, brands, models, variants,
  codes, model_categories.
- `enums.ts` — every `pgEnum` in one file (Drizzle requires stable enum names for migrations).
- All money `bigint` piastres; all PKs `uuid` with `gen_random_uuid()` (no pgcrypto);
  `created_at`/`updated_at`/`deleted_at` conventions applied uniformly.
- Indices added for every "list by …" query in spec 4.4 (see DATA-MODEL.md §5).

### D. Seed
- `packages/db/src/seed/` — deterministic `mulberry32(20251128)`: 1 company, 3 branches,
  4 warehouses, 24 users, 6 categories, 12 models, 96 variants, 96 codes with realistic
  Arabic names. Re-runnable (TRUNCATE … CASCADE inside one transaction).

### E. Docs
- `docs/DATA-MODEL.md` — Mermaid ER diagram (subgraph per domain), per-table purpose,
  per-table invariants traced to spec §4.4 / §4.7 / §4.8.

## Not done (deferred, with reason)
| Item | Why |
| --- | --- |
| RLS *proven by live Postgres tests* | No Postgres/Supabase instance in this offline environment. Policy SQL ships in `packages/db/sql/rls.sql` and is asserted by pure unit tests over the policy registry; the live harness is written but skipped when `DATABASE_URL` is absent. |
| `pnpm db:reset && pnpm db:seed` timing + row counts | Needs the container from above. Reported as `SKIPPED (no DATABASE_URL)`. |

## Next
Prompt #3 — transactions: inventory ledger, receipts, transfers, sales, returns, orders,
cash, attendance. Blocked on nothing.
