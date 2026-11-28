# services/api — BIGGEST API Worker

**Status: placeholder.** The worker compiles, serves `/health`, and answers every
other route with `501 not_implemented`. No database, no auth, no cloud account is
required in this phase.

## What exists

| File            | Purpose                                                          |
| --------------- | ---------------------------------------------------------------- |
| `src/index.ts`  | Hono app with `/health` and a catch-all 501.                     |
| `wrangler.toml` | Local-only config; `workers_dev = true`, bindings commented out. |
| `package.json`  | `hono` + `wrangler`; `dev` runs `wrangler dev` on `:8787`.       |

## Run it locally (optional)

```bash
pnpm --filter @biggest/api dev     # http://localhost:8787/health
```

`wrangler dev` runs entirely on your machine (local SQLite for D1 stand-ins).
Nothing is created in a Cloudflare account.

## What it will be

**Cloudflare Workers + Hono.** Chosen because:

- the admin and store are _static exports_ — the only server is the API, so a
  single edge runtime replaces an entire Node cluster;
- cold starts are negligible for reads that mostly hit KV/D1;
- no VPC, no container, no server to patch.

### Planned route surface

This mirrors `packages/api-client/src/index.ts`, which is already typed:

```
GET    /v1/products?cursor=&limit=
GET    /v1/products/:id
GET    /v1/branches
GET    /v1/branches/:id/stock
GET    /v1/orders?branchId=&cursor=
GET    /v1/orders/:id
GET    /v1/reports/summary?range=today|week|month
POST   /v1/sync/push          # batched, idempotent on mutationId
GET    /v1/sync/pull?since=   # cursor-based
POST   /v1/auth/token
```

### Non-negotiables for the implementation

1. **Errors are data.** Every handler returns `{ ok: false, error: { code } }`
   with a code from `API_ERROR_CODES` — never a raw 500 HTML page.
2. **Auth is explicit.** No route is public except `/health`; the branch
   operator's token carries `branchId`, and handlers must scope by it.
3. **Cursor pagination everywhere.** Branch sync must resume after a dropped
   connection; offsets are not resumable.
4. **Money is integer minor units** end to end (`@biggest/core`), never floats.
5. **Idempotency.** `POST /v1/sync/push` dedupes on `mutationId`.

## Not in this phase

Auth, D1/Supabase schema, rate limiting, CORS origins, deployment. See
`docs/PROGRESS.md` for the next-step recommendation.
