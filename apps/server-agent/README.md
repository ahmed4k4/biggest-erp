# apps/server-agent — the head-office service (D-85)

A Node process for the Head Office PC. It does the three things a Cloudflare
Worker cannot: it holds a real `pg_dump` binary, it runs for hours on a schedule,
and it writes files to a disk that survives a reinstall.

```
apps/server-agent
├─ src/config.ts      every value from the environment; DATABASE_URL required
├─ src/backup.ts      pg_dump → backups/{daily,weekly,monthly}; 7 / 4 / 12 retention
├─ src/excel.ts       streaming .xlsx writer + reader (exceljs)
├─ src/reports.ts     the three paged SQL sources (no buffering)
├─ src/scheduler.ts   the two cron jobs, injected so they are testable
├─ src/dashboard.ts   one page + JSON on 127.0.0.1:4001
└─ src/index.ts       start order, clean shutdown, Windows Service notes
```

## What it does

| Job     | When (default) | Output                                                              |
| ------- | -------------- | ------------------------------------------------------------------- |
| backup  | `0 2 * * *`    | `backups/daily/YYYY-MM-DD.dump`, rotated to the last 7              |
| archive | `0 3 * * 1`    | `archive/YYYY/YYYY-MM/week-WW/{sales,inventory,transfers}_Www.xlsx` |

Retention is **per pool**: 7 daily, 4 weekly, 12 monthly. A failed dump never
rotates the pool it would have written into — losing yesterday's good backup
because today's attempt failed is the one failure a shop cannot recover from.
`pg_dump` writes to `<name>.partial` and is renamed only on success.

## Configuration

Copy `.env.example` to `.env` (or set the variables on the service) and fill
`DATABASE_URL`. Nothing with a secret has a default: the service refuses to start
without a connection string rather than guessing.

## Running it

```powershell
pnpm --filter @biggest/server-agent build
$env:DATABASE_URL = "postgresql://user:password@host:5432/biggest"
node apps/server-agent/dist/index.js     # dashboard on http://127.0.0.1:4001/
```

As a Windows Service, any wrapper that starts `node dist\index.js` works; e.g. NSSM:

```powershell
nssm install BIGGEST-ServerAgent "C:\Program Files\nodejs\node.exe" "D:\CompanyData\agent\dist\index.js"
nssm set BIGGEST-ServerAgent AppEnvironmentExtra DATABASE_URL=postgresql://...
nssm set BIGGEST-ServerAgent AppDirectory D:\CompanyData\agent
nssm start BIGGEST-ServerAgent
```

The process handles `SIGINT`/`SIGTERM` (what a service stop sends) by stopping the
cron jobs and the listener, so a stop never interrupts a dump mid-file.

## Security

- Listens on `127.0.0.1` only. The dashboard reports operational truth about the
  company database; a shop's wifi is shared with customers.
- No secret is compiled in. `DATABASE_URL` and `PG_DUMP_PATH` come from the
  environment. `pg_dump --no-owner --no-privileges` so a restore does not depend on
  the roles of the machine that took the dump.
- The Excel queries are parameterised; the only values are the window bounds, and
  every one is a bound parameter.
