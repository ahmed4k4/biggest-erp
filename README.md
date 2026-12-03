# BIGGEST ERP

> ⚠️ **Internal snapshot — contains unreleased Phase-6 code. Not for deployment.**
>
> This tree is `develop` at the end of Phase 6 (returns, cashbox report, store
> pickup, security debt). The only deployable release is **`v0.4.0`**; the `v0.5.0`
> release PR (`release/v0.5.0`) is still awaiting a human squash-merge.
> See `handoff/STATE.md` and `handoff/QUESTIONS.md` Q7.

[![CI](https://github.com/ahmed4k4/biggest-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmed4k4/biggest-erp/actions/workflows/ci.yml)

A production-grade, multi-branch retail ERP for **BIGGEST**, an Egyptian men's
fashion house. This repository is a pnpm + Turborepo monorepo containing the
storefront, the operations console, the shared design system, and the typed
contracts that the API worker and the offline branch agent will implement in
later phases.

```
BIGGEST
├── apps/
│   ├── store          Next.js 15 · static export · Arabic-first storefront
│   ├── admin          Next.js 15 · static export · operations console
│   ├── branch-agent   Electron + SQLite        (placeholder — phase 3)
│   └── server-agent   head-office batch jobs   (placeholder — phase 4)
├── packages/
│   ├── ui             design system: tokens, 38 primitives, 7 motion primitives
│   ├── config         Tailwind v4 preset, ESLint flat configs, tsconfig bases
│   ├── i18n           ar/en dictionaries, direction, EGP formatting
│   ├── core           domain types + money helpers (integer piastres)
│   ├── api-client     typed contract for the API worker
│   ├── db             Drizzle/SQLite conventions            (placeholder)
│   └── sync           offline-first sync protocol           (placeholder)
├── services/api       Cloudflare Workers + Hono             (placeholder)
├── docs/              RUN, ARCHITECTURE, DECISIONS, PROGRESS, screenshots
└── scripts/           packaging + visual QA tooling
```

---

## Quick start

```bash
pnpm install
pnpm dev:store        # http://localhost:3000
pnpm dev:admin        # http://localhost:3001
```

Then open **http://localhost:3000/design** — the design-system showcase is the
visual contract for every later phase.

Full setup, build, and packaging instructions: **[docs/RUN.md](docs/RUN.md)**.

---

## Screenshots

| Store — mobile                                                  | Store — desktop                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| ![Store home on mobile](docs/screenshots/store-home-mobile.png) | ![Store home on desktop](docs/screenshots/store-home-desktop.png) |

| Admin dashboard                                          | Design system                                             |
| -------------------------------------------------------- | --------------------------------------------------------- |
| ![Admin dashboard](docs/screenshots/admin-dashboard.png) | ![Design system page](docs/screenshots/design-system.png) |

---

## What works today

- **Design system** — every primitive rendered in Arabic and English, light and
  dark, RTL and LTR, on `/design`.
- **Storefront** — sticky header with announcement marquee, oversized outline
  hero, department strip, horizontal product rail, manifesto band, footer.
  Twelve products of real mock data (Arabic names, EGP prices, sizes, colours).
- **Console** — RTL sidebar, breadcrumbs, theme toggle, four KPI cards, a table
  with loading and empty states, and an explicitly non-functional login screen.
- **Quality** — strict TypeScript, ESLint with real rules, Lighthouse mobile
  93 / 100 / 100 / 100, AA contrast on every text node, no horizontal overflow
  at 360 / 768 / 1024 / 1440.

## What is deliberately not built

No authentication, no API, no database, no checkout, no cart persistence. Each
is a later phase with its contract already written down. See
[docs/PROGRESS.md](docs/PROGRESS.md).

---

## The design direction

**Monochrome Brutalist Luxury**: matte black, bone paper, oversized editorial
type, full-bleed fields, generous negative space, calm motion. No soft shadows,
no gradients, no rounded-everything — separation comes from tone and hairlines.

The store is the _sharp_ surface (0px corners); the console is the _softer_ one
(10px). One token, `--radius-ui`, switches every component between them.

Typography: Anton (Latin display) · Inter Tight (Latin UI) · Alexandria (Arabic
display) · IBM Plex Sans Arabic (Arabic UI) · JetBrains Mono. All self-hosted at
build time by `next/font` — the deployed site never contacts Google.

**Arabic rules, enforced in CSS, not by review:** letter-spacing is always 0,
line-height is at least 1.7, `uppercase` and `tracking-*` are neutralised inside
RTL, and prices are laid out with explicit direction so the currency never
mirrors.

---

## Licence

Proprietary — © BIGGEST. All rights reserved.
