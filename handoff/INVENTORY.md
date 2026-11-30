<!-- updated: 2026-11-30T09:05:00+02:00 -->

# INVENTORY

## `services/api/` (on `phase4-clean`, at phase3-done state)

| File                | Purpose                                          |
| ------------------- | ------------------------------------------------ |
| `wrangler.toml`     | Cloudflare Worker config (KV bindings, vars)     |
| `src/index.ts`      | Worker entry — exports the Hono `app`            |
| `src/app.ts`        | builds the app, mounts middleware + routes       |
| `src/types.ts`      | `AppEnv` (Hono context variables)                |
| `package.json`      | dependencies (`hono`, `postgres`, `jose`, `zod`) |
| `tsconfig.json`     | extends the worker tsconfig base                 |
| `eslint.config.mjs` | flat ESLint config                               |

> Filled in as R3+ lands files. The wreckage branch's file list is preserved in
> `FORENSIC.md` §F8 for reference.

## `services/api/tests/`

| File                        | Purpose           |
| --------------------------- | ----------------- |
| _(none yet on this branch)_ | created in R9 (M) |

## `supabase/tests/`

| File               | Purpose                                 |
| ------------------ | --------------------------------------- |
| `invariants.sql`   | Phase-2 invariants 1–5                  |
| `rls.sql`          | Phase-2 RLS assertions                  |
| `transactions.sql` | Phase-3 invariants 1–15 + D-37          |
| `_assert.sql`      | assertion helper                        |
| `api_rls.sql`      | **to add** — RLS-through-API (8 blocks) |
