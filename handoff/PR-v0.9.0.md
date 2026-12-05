# release: v0.9.0 — Phase 9 (Admin Dashboard)

**Merges `release/v0.9.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 9 turns the admin console from a static mock into a working one: managers sign
in, see today's takings, and run the shop. Every figure comes from the API and every
number is computed in the database.

### Features

| Area           | Route                                     | Notes                                                              |
| -------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| Dashboard KPIs | `GET /v1/reports/dashboard?days=`         | today + window gross, low stock, online orders, a trend            |
| Sales report   | `GET /v1/reports/sales`                   | a page, newest first, filterable by state                          |
| One sale       | `GET /v1/reports/sales/:id`               | its lines, totals and prior returns                                |
| Inventory      | `GET /v1/reports/inventory?warehouse_id=` | stock per variant, zeros included, `low` flagged                   |
| Console        | `apps/admin`                              | login, dashboard, catalogue, inventory, sales, customers, settings |

### Migrations

`0036` — four report functions. Additive: no table, column or policy is touched.

### Fixed

- **CI failed on every run** with _"Multiple versions of pnpm specified"_: two
  `pnpm/action-setup` steps pinned `version: 9` against `packageManager pnpm@10.20.0`.
  The key is removed; the action reads `packageManager`.
- The dashboard trend rendered as one solid block (every bar at 100 % of a
  same-value maximum).
- Catalogue and every table page threw a client-side exception: Radix `Select`
  refuses an empty value, and `Table` needs `TableWrapper`.

## Gates on this branch

```
typecheck     11/11, 0 errors
lint          11/11, 0 warnings
build         4/4 (admin, store, branch-agent, api)
test:core     150 passed
test:db       118/118 assertions
test:api      432 passed, 30 files
admin         11 passed
admin e2e     12 passed
branch-agent  40 passed
```

## Review notes

- **The report functions are `SECURITY INVOKER`.** They run through `withRole`, so the
  Phase-2 policies decide visibility — a `SECURITY DEFINER` report would have to
  re-implement every policy, which is the hole the orchestrators exist to close.
- **A KPI cannot disagree with the sales page.** Both read the same ledger in SQL; a
  test asserts the dashboard's window total equals the sales it summarises.
- **The console holds one short-lived access token**, in `localStorage`, and no refresh
  token, `service_role` key or storefront token. The renderer ships no third-party
  script and a CSP forbidding inline script.
- **The auth guard is a usability layer, not the boundary.** Every route the console
  calls is behind `requireAuth` plus a permission check; a user who defeated the guard
  would land on 401s, not data.
- **The catalogue is read-only and the page says so.** There is no create endpoint
  yet, so it lists and previews codes (the same template the Branch Agent resolves a
  scan with) rather than offering a form that would 404.
- **Deployment:** a browser enforces Private Network Access between loopback ports, so
  the console and API belong behind one origin in production (a reverse proxy at
  `/v1`). Locally, serve from a dev proxy or run the E2E with the policy disabled.
- Deliberately **not** in this release: reporting exports and hardware integration
  (Phase 10), which target `v0.10.0`.
