# apps/server-agent — placeholder

**Status: not implemented in this phase.** Reserved package boundary; no code.

## What it will be

A small **head-office service** for work that must not run inside a Cloudflare
Worker:

- **Long-running scheduled jobs** — nightly stock reconciliation, season-end
  markdowns, e-mail batching. Workers have CPU/time limits and no cron process,
  so anything that needs minutes belongs here.
- **Heavy reporting** — month-end P&L across branches, exporting large CSVs.
- **Print bridge** for head-office label printers.
- **Supabase service-role tasks** — anything that needs elevated privileges and
  must never be exposed to a client (e.g. backfills).

## Relationship to services/api

```
apps/branch-agent ──► services/api (Workers, request path) ──► Supabase
                            ▲
apps/server-agent ──────────┘  (scheduled / batch, same contracts)
```

`apps/server-agent` is a Node process that calls the same `@biggest/api-client`
contract (or the database directly, with service-role credentials). It is _not_
on the request path, so it can be restarted and deployed independently.

## Deferred until

- the API Worker and its auth are live,
- the sync protocol has been exercised against the branch agent,
- we know the actual nightly job list.

Until then, no build, no dependencies, no entry point — deliberately.
