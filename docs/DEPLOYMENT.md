# Deployment

> **Status: not yet deployed.** Everything below is the procedure this repository is
> built for, written against the actual configuration (`services/api/wrangler.toml`,
> `packages/db/drizzle/`, the two agents). Nothing in the repo has been pushed to a
> real Cloudflare or Supabase account — that is a deliberate step for the owner to take,
> with their own credentials, once they have read this page.
>
> Two facts to know before you start:
>
> 1. **The API is a Cloudflare Worker and the database is Postgres.** The Worker has no
>    persistent connection; it uses `postgres.js` over TCP with the `nodejs_compat` flag.
>    That is why `compatibility_flags` is set and must stay set.
> 2. **Row-level security is the security boundary, not the API.** The Worker connects as
>    a least-privilege role and sets the caller's claims per transaction. A deployment
>    that connects as a superuser (or as `service_role`) silently disables every policy.
>    Step 2.4 is the one that must not be skipped.

---

## 0. What you will end up with

| Piece         | Runs on                       | Address                         |
| ------------- | ----------------------------- | ------------------------------- |
| API           | Cloudflare Workers            | `https://api.<domain>` (custom) |
| Storefront    | Cloudflare Pages              | `https://<domain>`              |
| Admin console | Cloudflare Pages              | `https://admin.<domain>`        |
| Database      | Supabase (Postgres 15+)       | `db.<project>.supabase.co:5432` |
| Branch Agent  | each shop's PC (Electron)     | `http://127.0.0.1:4000` (local) |
| Server Agent  | head-office PC (Node service) | `http://127.0.0.1:4001` (local) |

---

## 1. Supabase — the database

### 1.1 Create the project

1. Create a project at [supabase.com](https://supabase.com). Choose the region closest
   to Egypt (`eu-central-1` is the usual choice).
2. Save the **database password** — it is shown once.
3. From _Project Settings → Database_, copy the **connection string** (direct, port
   `5432`, **not** the pooled one). The Worker needs a direct connection for
   transaction-scoped `SET LOCAL`.

```
postgresql://postgres:<PASSWORD>@db.<PROJECT>.supabase.co:5432/postgres
```

### 1.2 Apply the schema

The migrations are plain SQL and are applied by the repository's runner, which records
each file in a `_migrations` table. Do **not** use `drizzle-kit push` here: the schema
contains RLS policies, triggers and `SECURITY DEFINER` functions that a diff-based push
does not create.

```bash
export DATABASE_URL="postgresql://postgres:<PASSWORD>@db.<PROJECT>.supabase.co:5432/postgres"
pnpm db:migrate      # applies packages/db/drizzle/*.sql in order, 0001 … 0037
```

Verify:

```sql
select count(*) from _migrations;              -- 39
select count(*) from pg_policies where schemaname = 'public';  -- must be > 0
```

### 1.3 The roles the policies expect

Migration `0006` creates `app_role`, `authenticated` and `anon` if they are missing, and
`grant_app_role()` grants the table privileges. Run it once after migrating:

```sql
select grant_app_role();
```

> **Why a separate role.** A superuser (and any role with `BYPASSRLS`) ignores every
> policy. The API must connect as a role that is **not** a superuser and **not** a
> member of `service_role`. On Supabase, `postgres` is a superuser — do not use it for
> the Worker.

### 1.4 Create the API's login

```sql
create role biggest_api login password '<A_LONG_RANDOM_PASSWORD>' nosuperuser nobypassrls;
grant authenticated to biggest_api;      -- so SET LOCAL ROLE authenticated is permitted
grant usage on schema public, auth, app to biggest_api;
select grant_app_role();                 -- idempotent; also covers future tables
```

Your `DATABASE_URL` secret is now:

```
postgresql://biggest_api:<A_LONG_RANDOM_PASSWORD>@db.<PROJECT>.supabase.co:5432/postgres
```

Test it before deploying — this is the check that catches a `service_role` mistake:

```bash
psql "$DATABASE_URL" -c "select current_user, current_setting('is_superuser')"
# current_user must be biggest_api, is_superuser must be off
```

### 1.5 Seed (first install only)

```bash
pnpm db:seed
```

The seed creates the demo shop and its owner (`+201011000000`, PIN `1000`). **Change
that PIN before real use**, and create real staff through the console.

---

## 2. Cloudflare — R2, KV, secrets, the Worker

### 2.1 R2 buckets

```bash
npx wrangler r2 bucket create biggest-images        # product images
npx wrangler r2 bucket create biggest-invoices      # generated PDFs (Phase 11+)
```

Bind them in `services/api/wrangler.toml`:

```toml
[[r2_buckets]]
binding = "IMAGES"
bucket_name = "biggest-images"
```

### 2.2 KV namespaces

The two KV namespaces are **optional** — the idempotency and rate-limit middleware fall
back to an in-process store when unbound (D-46). In production you want them bound, so
the limits are shared across Worker isolates:

```bash
npx wrangler kv namespace create IDEMPOTENCY_KV
npx wrangler kv namespace create RATE_LIMIT_KV
```

Each command prints an `id`. Uncomment and fill the blocks in `wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "IDEMPOTENCY_KV"
id = "<printed id>"

[[kv_namespaces]]
binding = "RATE_LIMIT_KV"
id = "<printed id>"
```

### 2.3 Secrets

Secrets are **never** written to `wrangler.toml` — that file is committed. Set them
with `wrangler secret put`, which stores them encrypted on Cloudflare:

```bash
cd services/api

# The connection string from step 1.4 (the biggest_api login, not postgres).
npx wrangler secret put DATABASE_URL

# 32+ random bytes. This signs every access token.
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
npx wrangler secret put JWT_SECRET

# A comma-separated allow-list. A browser treats an origin absent from the CORS
# decision as blocked, so this must contain the exact deployed origins.
npx wrangler secret put CORS_ORIGINS
#   https://<domain>,https://admin.<domain>
```

`JWT_ISSUER` and `JWT_AUDIENCE` are non-secret and already in `[vars]`.

### 2.4 Deploy the Worker

```bash
cd services/api
npx wrangler deploy
```

Then **immediately verify the boundary** — this is the step that catches a
misconfigured `DATABASE_URL`:

```bash
curl -s https://biggest-api.<subdomain>.workers.dev/health
# {"ok":true,...}

# An unauthenticated read must be 401, not data.
curl -s -o /dev/null -w "%{http_code}\n" https://biggest-api.<subdomain>.workers.dev/v1/sales
# 401
```

If the second call returns `200` with rows, stop: the Worker is connecting as a
privileged role and RLS is not applying.

### 2.5 A custom domain (recommended)

Workers → your Worker → _Settings → Triggers → Custom Domains_ → `api.<domain>`.
Cloudflare issues the certificate. Do this **before** pointing the apps at it, so the
origins in `CORS_ORIGINS` never have to change twice.

---

## 3. Cloudflare Pages — the two Next.js apps

Both apps are `output: "export"` — they are static files, with no server-side rendering
and no Node runtime. That is deliberate: the storefront is a brochure plus a catalogue,
and the console is an API client.

```bash
# Storefront
pnpm --filter @biggest/store build
npx wrangler pages deploy apps/store/out --project-name biggest-store

# Console
pnpm --filter @biggest/admin build
npx wrangler pages deploy apps/admin/out --project-name biggest-admin
```

**Before building**, point each app at the deployed API. Both read a build-time env var:

```bash
NEXT_PUBLIC_API_BASE=https://api.<domain> pnpm --filter @biggest/store build
```

Then, in the Pages project:

| Setting               | Value                                |
| --------------------- | ------------------------------------ |
| Custom domain         | `<domain>` (store), `admin.<domain>` |
| Build command         | _(none — you deploy `out/`)_         |
| Environment variables | `NEXT_PUBLIC_API_BASE`               |

Add both deployed origins to the API's `CORS_ORIGINS` secret (step 2.3) and redeploy the
Worker. A browser enforces this; a missing origin is a blocked request, not a warning.

---

## 4. The Branch Agent — one per shop

An Electron app that runs a local server and a local SQLite file. It is **not** served
from the internet: it binds `127.0.0.1` only, because the till's sale endpoint has no
remote authentication.

### 4.1 Package it

```bash
pnpm --filter @biggest/branch-agent package
# → apps/branch-agent/release/BIGGEST-Branch-Agent-<version>-setup.exe
```

Copy the installer to the shop PC and run it. The database is created at
`%APPDATA%/BIGGEST/branch.db` on first launch.

### 4.2 Pair the till (once, with internet)

1. Register the device from the console: _Settings → Devices → Register_, choosing the
   branch and a **unique label** (e.g. `TILL-1`). The label is part of the invoice
   number, so two tills must never share one.
2. Copy the device token into the till's `device_state` row — the pairing screen does
   this. The token is stored in SQLite, never in a rendered bundle.
3. Let one sync complete. The catalogue arrives through the change feed; the till can
   then sell with no internet.

### 4.3 Printer and scanner

Open **Hardware** in the till header. Print one proof per capability — receipt, QR,
barcode, Arabic — and scan a product. If the Arabic line prints zeros, the printer is
not honouring code page 1256; if the scanner types but never submits, its _Enter_
suffix is not configured.

### 4.4 Settings that matter

| Variable                   | Default                 | Meaning                               |
| -------------------------- | ----------------------- | ------------------------------------- |
| `BRANCH_API_BASE`          | `http://127.0.0.1:8787` | **set to `https://api.<domain>`**     |
| `BRANCH_PORT`              | `4000`                  | the local server (loopback only)      |
| `BRANCH_PRINTER_ENABLED`   | `0`                     | `1` once a printer is configured      |
| `BRANCH_PRINTER_INTERFACE` | `tcp://127.0.0.1:9100`  | `tcp://<ip>:9100` or `printer:<name>` |

---

## 5. The Server Agent — the head-office PC

A Node service. It needs a real `pg_dump` and a disk that survives a reinstall.

### 5.1 Build

```bash
pnpm --filter @biggest/server-agent build
# → apps/server-agent/dist/index.js  (one bundled file)
```

Copy `dist/` and `node_modules/` (production only) to the head-office PC, e.g.
`D:\CompanyData\agent\`.

### 5.2 Install as a Windows Service

Any wrapper that starts `node dist\index.js` works. NSSM is the simplest:

```powershell
nssm install BIGGEST-ServerAgent "C:\Program Files\nodejs\node.exe" "D:\CompanyData\agent\dist\index.js"
nssm set BIGGEST-ServerAgent AppDirectory D:\CompanyData\agent
nssm set BIGGEST-ServerAgent AppEnvironmentExtra DATABASE_URL=postgresql://biggest_api:<PASSWORD>@db.<PROJECT>.supabase.co:5432/postgres
nssm set BIGGEST-ServerAgent AppEnvironmentExtra AGENT_DATA_DIR=D:\CompanyData
nssm set BIGGEST-ServerAgent AppEnvironmentExtra PG_DUMP_PATH=C:\Program Files\PostgreSQL\16\bin\pg_dump.exe
nssm start BIGGEST-ServerAgent
```

The service handles `SIGINT`/`SIGTERM` (what a service stop sends) by stopping its cron
jobs and listener, so a stop never interrupts a dump mid-file.

### 5.3 Verify

Open `http://127.0.0.1:4001/` **on that PC**. It must show:

- the last backup (or `NEVER RUN` before the first 02:00),
- free disk space — a backup that fills the disk takes the service down with it,
- both connection lights.

Run one backup immediately rather than waiting for the schedule:

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:4001/api/run/backup
```

Then confirm a file exists at `D:\CompanyData\backups\daily\<today>.dump`.

### 5.4 Restore drill (do this once, before you need it)

A backup nobody has restored is a hope, not a backup:

```bash
createdb biggest_restore_test
pg_restore --no-owner --no-privileges -d biggest_restore_test D:\CompanyData\backups\daily\2026-12-08.dump
psql biggest_restore_test -c "select count(*) from sales"
dropdb biggest_restore_test
```

---

## 6. Checklist before you call it live

- [ ] `pnpm db:migrate` shows **39** in `_migrations`
- [ ] `select grant_app_role()` has been run
- [ ] The API connects as `biggest_api`, **not** `postgres` / `service_role`
- [ ] `GET /v1/sales` without a token returns **401**
- [ ] `JWT_SECRET` is 32+ random bytes and stored with `wrangler secret put`
- [ ] Both deployed origins are in `CORS_ORIGINS`
- [ ] The demo PIN `1000` has been changed
- [ ] One till has completed a full sync and sold offline, then synced
- [ ] One backup has been taken **and restored** successfully
- [ ] The dashboard on `127.0.0.1:4001` shows both connection lights green

---

## 7. What this repository does not do for you

- **DNS.** Pointing `<domain>` at Pages and `api.<domain>` at the Worker is a Cloudflare
  dashboard step.
- **Certificate handling.** Cloudflare issues and renews it automatically once a custom
  domain is attached.
- **The ETA submission.** `apps/branch-agent/src/main/eta.ts` is a stub that maps and
  logs; it sends nothing. It needs a client id/secret, a signing certificate and a
  sandbox approval from the Egyptian Tax Authority.
