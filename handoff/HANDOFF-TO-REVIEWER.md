<!-- updated: 2026-12-08T00:00:00+02:00 -->

# HANDOFF TO REVIEWER — v1.0.0 (final)

**Status: Phase 11 is complete on `develop` and on `release/v1.0.0`.**
`v0.10.0` was released (`main` = `f4b81a5`). The final release PR awaits a human
squash-merge — **QUESTIONS Q13**. No new business logic was added in this phase.

---

## 1. State

| Field             | Value                                                                          |
| ----------------- | ------------------------------------------------------------------------------ |
| phase             | 11 — final polish, E2E, documentation, production: **COMPLETE**                |
| branch            | `develop` (tip of `origin/main..develop`) · `main` = `f4b81a5` = **`v0.10.0`** |
| release branch    | `release/v1.0.0` = `bf5add0`, pushed; all 13 packages at `1.0.0`               |
| last completed    | E — handoff refresh + final zips                                               |
| next item         | the owner's deployment — `docs/DEPLOYMENT.md`                                  |
| blocked_by        | nothing on the code path; the `v1.0.0` merge is a human click                  |
| safe_to_resume_at | `docs/DEPLOYMENT.md`; migrations end at **`0037`**                             |

**Verified:** typecheck **13/13** · lint **13/13** · build **4/4** · test:core 150 ·
test:db **116/116** · test:api **432** · test:e2e **33 assertions** · server-agent **16** ·
branch-agent **57** · `audit --prod` **0 critical / 0 high**.

---

## 2. Read these first

Three things a reviewer should look at before the diff, in this order:

### 2.1 The two defects that made the system not work

Both were invisible to the tests of the package that contained them, and both break the
system _between_ packages. That is the whole reason Phase 11 exists.

1. **A new product could never reach a till** — `0037_catalog_change_feed.sql`.
   The change feed carried only the seventeen transactional tables. A transfer's _stock_
   synced and the catalogue did not, so the till refused the sale with "not in the local
   catalogue". The five catalogue tables now emit change-log rows (company-wide scope).
2. **No sale could ever sync** — `apps/branch-agent/src/sync/engine.ts`.
   `createHttpClient` never sent `X-Idempotency-Key`, which every non-GET requires (D-53),
   so **every** push was refused with `400 IDEMPOTENCY_KEY_REQUIRED`. The sync unit tests
   inject a fake `HttpClient`, which is exactly why this survived eight phases. This is the
   most consequential defect in the project: the offline-first promise did not hold.

### 2.2 `api_rls` had never executed

`.github/workflows/ci.yml` ran `test:db` **before** `db:seed`. The SQL suites assert
against seeded data, so on a fresh CI database they died at their first fixture — and
because they run with `ON_ERROR_STOP`, the failure looked like an environment problem.
The step order is corrected and the suite now creates the fixtures it needs. Once it
could run, its 27 assertions found a fourth defect: `fn_record_attendance` treated a valid
head-office device (`branch_id` NULL by design) as `SCOPE_VIOLATION`.

### 2.3 The E2E asserts on the database, not on responses

`scripts/e2e-full-loop.mjs` (33 assertions). A `201` is a claim; the row is the fact. It
creates `biggest_e2e`, drops it at the end, and never touches a development database.

---

## 3. What this phase added

| Piece            | Where                                              | Why                                                                           |
| ---------------- | -------------------------------------------------- | ----------------------------------------------------------------------------- |
| Full-loop E2E    | `scripts/e2e-full-loop.mjs`, `pnpm test:e2e`       | the only test that proves the four products are one system                    |
| Catalogue feed   | `packages/db/drizzle/0037_catalog_change_feed.sql` | defect 2.1.1                                                                  |
| Push idempotency | `apps/branch-agent/src/sync/engine.ts`             | defect 2.1.2                                                                  |
| Attendance scope | `0030_attendance_security.sql`                     | branchless devices                                                            |
| CI order         | `.github/workflows/ci.yml`                         | `db:seed` before `test:db`                                                    |
| README           | `README.md`                                        | was frozen at Phase 6 (called the API, db, sync and both agents placeholders) |
| Deployment       | `docs/DEPLOYMENT.md`                               | Supabase · Cloudflare · both agents · restore drill                           |
| User manual      | `docs/USER_MANUAL.md`                              | Arabic, for the owner and the cashier                                         |
| Dev database     | `docker-compose.yml`                               | the quick start named a container that did not exist                          |
| Dependencies     | `package.json`                                     | production tree: 0 critical, 0 high                                           |

---

## 4. Security review (final)

| Check                       | Result                                                                                                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. No committed secrets** | **Clean.** Every `DATABASE_URL` / `JWT_SECRET` hit is a reference, a placeholder, or the CI throwaway (`postgres:postgres@localhost`). No JWT, service-role key or `sk-…` key in the tree. CI runs its own scan.                                                       |
| **B. `.gitignore`**         | `.env`, `.dev.vars`, `dist/`, `coverage/`, `.next/`, now also **`*.dump`**, **`*.xlsx`**, `*.csv` and the agent's `backups/`, `archive/`, `logs/`. A dump is the whole database in one file.                                                                           |
| **C. `pnpm audit --prod`**  | **0 critical, 0 high.** `hono` 4.10.8 → 4.12.25 (4 advisories, the request path), `zod` → 4.6.6 (432 API tests pass on v4), `cross-spawn` → 7.1.1 (critical, Windows — the till runs on Windows), `postcss`, `unzipper`, `playwright`.                                 |
| **D. Dev-only advisories**  | **36 high / 5 critical remain**, all in `vitest`, `faker`, image tooling and `wrangler`. None is loaded by the Worker or either agent. Named here rather than rounded to zero; they cannot be fixed without a major toolchain bump, which is a separate piece of work. |
| **E. RLS boundary**         | `docs/DEPLOYMENT.md` § 1.4 and § 2.4 make connecting as a **non-superuser** an explicit, verifiable step (`select current_setting('is_superuser')`), with a `curl` check that an unauthenticated read is `401`.                                                        |
| **F. ETA stub**             | Still sends nothing: no endpoint, no token, no certificate; toggle off by default.                                                                                                                                                                                     |

---

## 5. Honest limitations (do not describe these as done)

- **Nothing has been deployed.** `docs/DEPLOYMENT.md` is written against the real
  `wrangler.toml` and a real migration run, but has **not** been executed against a real
  Cloudflare or Supabase account. Treat the account steps as reviewed-but-unproven.
- **The ETA integration is a stub.** It maps and logs; it does not submit.
- **The admin console has no create endpoints** for products (a decision, not a gap).
- **The Server Agent installer is documented, not shipped** (NSSM/`sc.exe`).
- **Dev-dependency vulnerabilities** remain (see § 4 D).

---

## 6. Decision record

- **D-88** — end-to-end verification is one executable script that drives every product
  and asserts on the database (see § 2.3), run before every release.
- **D-89** — documentation is part of the deliverable, and every command it names is
  executed before it is written down.

---

## 7. Resume point

`release/v1.0.0` = `bf5add0`, open as **Q13**. After the squash-merge: tag `v1.0.0` on
`main`, back-merge into `develop`, delete `release/v1.0.0`. Then the owner's deployment:
`docs/DEPLOYMENT.md` § 1–3, change the demo PIN, install one till, sell offline once, and
**restore one backup**.
