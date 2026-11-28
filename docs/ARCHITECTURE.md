# ARCHITECTURE.md

A short map of how BIGGEST is put together, and why.

---

## 1. Shape

```
                    ┌───────────────────────────┐
   shop floor ──────┤  apps/branch-agent        │  Electron + SQLite
                    │  offline source of truth  │  (phase 3)
                    └────────────┬──────────────┘
                                 │  sync outbox (idempotent, cursored)
                                 ▼
  browser ──► apps/store    ┌──────────────┐    ┌──────────────┐
  browser ──► apps/admin ──►│ services/api │───►│  Supabase    │
             (static HTML)  │ CF Workers   │    │  Postgres    │
                            │ Hono         │    │  (phase 2)   │
                            └──────────────┘    └──────────────┘
```

The two browser apps are **static exports**. There is no Node server anywhere in
this phase, and none is planned for the web tier: the only server is the API
Worker.

## 2. Why static exports

`output: 'export'` means the store and the console are HTML, CSS and JS files
that can be dropped on any CDN. That choice drives several other decisions:

- **No server actions, no middleware, no ISR.** Anything dynamic is client-side
  and calls the API worker directly.
- **`<html lang dir>` is decided at build time.** Arabic/RTL is the prerendered
  default; a saved language preference is re-applied on mount.
- **Theme is applied before first paint** by a tiny inline script, because a
  static page cannot know the visitor's preference on the server.
- **Images are unoptimised.** `next/image` needs a server; product art will be
  pre-sized at build time instead.

## 3. Layering inside a request

```
page.tsx            server component (no data fetching in this phase)
  └─ *-header.tsx   "use client" — interactivity only
       └─ @biggest/ui        presentational, no data
            └─ @biggest/i18n  copy + direction + formatting
                 └─ @biggest/core  types + money maths
```

Rules:

1. **`@biggest/ui` never imports an app.** It is framework-agnostic: no
   `next/link`, no router, no `next/font`. Icons, primitives and motion only.
2. **`@biggest/core` is dependency-free** and side-effect-free. It holds the
   domain types and the money helpers, so the worker, the branch agent and the
   browser all compute prices with the same integer arithmetic.
3. **`@biggest/api-client` owns the HTTP contract.** Apps depend on the
   interface; the worker implements it.

## 4. The design system

Three layers, in this order:

```
primitive tokens   --ink-950, --flame, --r-sm …
      ↓
semantic aliases   --bg, --surface, --text, --border, --accent …
      ↓
utilities          bg-surface, text-muted, rounded-(--radius-ui)
```

A component only ever reads **semantic** tokens. That is what makes the theme
switch a one-line change (`data-theme="dark"`) and makes the store/admin
distinction a single variable (`--radius-ui`).

The Tailwind preset lives in `packages/config/src/tailwind/index.css` and is
consumed with one import. It contains the token definitions, the type scale, the
motion tokens, the RTL rules and the signature surface treatments. Apps add only
locale-independent additions of their own.

> **Note on Tailwind v4 and pnpm.** Tailwind does not scan `node_modules`, and
> pnpm symlinks workspace packages there. The preset therefore declares
> `@source "../../../ui/src"` explicitly, otherwise every class used only inside
> `packages/ui` would be missing from the build.

## 5. Direction and numbers

RTL is handled structurally, not per-locale:

- spacing and borders use logical properties (`ps-*`, `pe-*`, `border-s`, …)
- panels are positioned with `inset-inline-start`, so a drawer enters from the
  right in Arabic with no extra CSS
- icons that imply direction carry `.icon-directional` and are mirrored by one
  rule; symmetric icons are never flipped
- **numbers stay Latin and LTR** in both locales, isolated with `<bdi>` where a
  price mixes digits and Arabic currency letters

Arabic typography is enforced in CSS rather than by review: `letter-spacing: 0`,
line-height ≥ 1.7, and `uppercase`/`tracking-*` neutralised inside RTL.

## 6. Money

All amounts are **integer piastres** (`MinorUnits` in `@biggest/core`). No
floating-point arithmetic touches a total. `toMinor`, `sumMinor`,
`applyDiscount` and `availableStock` are the only operations allowed on money,
and every one of them works on integers.

## 7. Offline-first (phase 3 onwards)

The checkout path never depends on the network:

```
cashier action → branch SQLite commit → sync_outbox → API worker
                       │
                       └── receipt prints immediately
```

`@biggest/sync` pins the protocol: every queued write carries a client-generated
`mutationId`, so a retried batch after a dropped response is harmless; pulls are
cursor-based, so a sync resumes exactly where it stopped.

## 8. Deliberate omissions in this phase

| Omitted               | Why                                                   | When      |
| --------------------- | ----------------------------------------------------- | --------- |
| Auth                  | Needs the worker and a token issuer                   | Phase 2   |
| API worker routes     | Contract is written, implementation is not            | Phase 2   |
| Database / migrations | Schema conventions are agreed, tables are not created | Phase 2–3 |
| Cart / checkout       | Belongs with the real product data                    | Phase 2   |
| Search                | Needs the API                                         | Phase 2   |

See [DECISIONS.md](DECISIONS.md) for the alternative that was rejected each
time.
