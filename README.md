# BIGGEST ERP

[![CI](https://github.com/ahmed4k4/biggest-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmed4k4/biggest-erp/actions/workflows/ci.yml)

A multi-branch retail ERP for **BIGGEST**, an Egyptian men's fashion house: a public
storefront, an operations console for head office, a Cloudflare Worker API, an
**offline-first till** that keeps selling with no internet, and a head-office agent
that takes backups and writes the weekly archive.

Everything is written around one constraint that shapes the whole design: **a cashier
must be able to sell when the internet is down**, and the sale must still be the same
sale the head office sees an hour later.

---

## Architecture

```mermaid
graph TB
    subgraph shops["Branches (each shop)"]
        BA["Branch Agent<br/>(Electron + SQLite)<br/>the till"]
        HW["Printer · Scanner<br/>(ESC/POS)"]
        BA --- HW
    end

    subgraph cloud["Cloudflare"]
        API["API Worker<br/>(Hono + postgres.js)"]
        KV["KV<br/>idempotency · rate limit"]
        R2["R2<br/>images"]
    end

    subgraph data["Supabase"]
        PG[("Postgres<br/>RLS on every table")]
    end

    subgraph hq["Head Office (Windows)"]
        SA["Server Agent<br/>(Node service)"]
        BK["backups/ (pg_dump)"]
        AR["archive/ (.xlsx)"]
        SA --- BK
        SA --- AR
    end

    WEB["Storefront<br/>(Next.js, static)"]
    ADM["Admin Console<br/>(Next.js, static)"]

    BA -- "sync: pull change feed / push outbox" --> API
    BA -. "offline: sells from SQLite" .-> BA
    WEB --> API
    ADM --> API
    API --> PG
    API --> KV
    API --> R2
    SA -- "nightly pg_dump" --> PG
    SA -- "weekly export" --> PG
```

**The two halves.** A till is the source of truth for its own sales while it is
offline: it writes a local transaction (header, lines, stock ledger, outbox row) and
returns the invoice number immediately. A sync loop then pushes the outbox and pulls a
change feed. The server re-derives totals and stock from the payload, so a till cannot
inflate or erase anything — the sale is a _fact_, not a claim about a balance.

**The rules live in the database.** Money is integer piastres. Stock is an append-only
ledger, never a mutable number. Invoice numbers are per-branch-per-device so two
offline tills cannot collide. Row-level security is on every table, and the API reaches
the database as a least-privilege role — the write paths that must bypass a policy are
`SECURITY DEFINER` functions that re-check the caller's JWT scope themselves.

---

## Repository layout

```
biggest-erp/
├── apps/
│   ├── store           Next.js 15 · static export · Arabic-first storefront
│   ├── admin           Next.js 15 · static export · operations console
│   ├── branch-agent    Electron + better-sqlite3 · the offline till
│   └── server-agent    Node service · backups, Excel archive, local dashboard
├── packages/
│   ├── ui              design system: tokens, primitives, motion
│   ├── config          Tailwind preset, ESLint flat configs, tsconfig bases
│   ├── i18n            ar/en dictionaries, direction, EGP formatting
│   ├── core            domain types + money helpers (integer piastres)
│   ├── api-client      typed contract shared by the API and the agents
│   ├── db              Drizzle schema, SQL migrations, seed
│   └── sync            the offline-first sync protocol
├── services/api        Cloudflare Worker (Hono) — the request path
├── scripts/            db lifecycle, packaging, and the full-loop E2E
├── docs/               DEPLOYMENT · USER_MANUAL · RUN · ARCHITECTURE · DECISIONS
└── handoff/            STATE · GIT-LOG · TESTS · QUESTIONS · release notes
```

---

## Prerequisites

| Tool           | Version  | Why                                                        |
| -------------- | -------- | ---------------------------------------------------------- |
| Node.js        | **20+**  | the API imports ESM with `import.meta`; Node 18 fails      |
| pnpm           | **10.x** | `packageManager` pins it; CI reads that field              |
| Docker         | any      | the development Postgres (`docker compose up -d db`)       |
| Cloudflare     | account  | only to deploy (`wrangler`); not needed to develop or test |
| PostgreSQL 15+ | any      | the target for `.dump` files (only to _restore_ a backup)  |

---

## Quick start

```bash
pnpm install
docker compose up -d db          # Postgres on localhost:54329 (biggest-db)
pnpm db:migrate                  # 39 migrations
pnpm db:seed                     # the demo shop: 40 models, 520 variants, 203 customers
```

Then, in separate terminals:

```bash
pnpm --filter @biggest/api dev        # the API worker   → http://127.0.0.1:8787
pnpm dev:admin                        # the console      → http://localhost:3001
pnpm dev:store                        # the storefront   → http://localhost:3000
pnpm --filter @biggest/branch-agent dev   # the till (Electron)
```

The seed's owner is **`+201011000000`**, PIN **`1000`**. Every demo user follows the
same pattern (`+201011000001`, PIN `1001`, …).

To prove the whole system works together, run the full loop:

```bash
pnpm test:e2e        # creates its own database, drives every product, drops it after
```

---

## Documentation

| Document                                                           | For                                                            |
| ------------------------------------------------------------------ | -------------------------------------------------------------- |
| **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**                       | putting it in production: Supabase, Cloudflare, the two agents |
| **[docs/USER_MANUAL.md](docs/USER_MANUAL.md)**                     | the owner and the cashier — **in Arabic**                      |
| [docs/RUN.md](docs/RUN.md)                                         | day-to-day development                                         |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                       | how the pieces fit, and why                                    |
| [docs/DECISIONS.md](docs/DECISIONS.md)                             | every ADR with its reason and its revisit trigger              |
| [handoff/STATE.md](handoff/STATE.md)                               | current state, gates, and the next step                        |
| [handoff/RELEASE_NOTES-v1.0.0.md](handoff/RELEASE_NOTES-v1.0.0.md) | the whole project in one page                                  |

---

## Quality gates

Every change must pass all of these. They run in CI on every push to `develop` and
every PR to `main`.

```bash
pnpm typecheck                                  # 0 errors
pnpm lint                                       # 0 warnings
pnpm build                                      # 4/4 packages
pnpm test:core                                  # 150 unit tests
pnpm test:db                                    # 116 SQL assertions (RLS, invariants, transactions)
pnpm test:api                                   # 432 API tests against a real Postgres
pnpm --filter @biggest/server-agent test        # 16
pnpm --filter @biggest/branch-agent test        # 57
pnpm test:e2e                                   # the full loop, every product
```

---

## The design direction

**Monochrome Brutalist Luxury**: matte black, bone paper, oversized editorial type,
full-bleed fields, generous negative space, calm motion. The store is the _sharp_
surface (0 px corners); the console is the _softer_ one (10 px). One token switches
every component between them.

Typography: Anton · Inter Tight · Alexandria · IBM Plex Sans Arabic · JetBrains Mono —
all **self-hosted from `@fontsource` via `next/font/local`**, so a build never touches
the network and the deployed site never contacts Google.

Arabic rules are enforced in CSS, not by review: letter-spacing is always 0, line-height
is at least 1.7, `uppercase`/`tracking-*` are neutralised inside RTL, and prices are laid
out with explicit direction so the currency never mirrors.

---

## Licence

Proprietary — © BIGGEST. All rights reserved.
