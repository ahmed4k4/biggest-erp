# BIGGEST ERP — Release Notes v1.0.0

> **Verified, documented, ready for the owner's deployment.**
> `main` will hold `v1.0.0` once Q13 is merged. Nothing has been deployed to a real
> Cloudflare or Supabase account; `docs/DEPLOYMENT.md` is the guide for doing that.

---

## What this is

A multi-branch retail ERP for **BIGGEST**, an Egyptian men's fashion house. Four
products and one database:

| Product           | What it is                                              | Who uses it    |
| ----------------- | ------------------------------------------------------- | -------------- |
| **Storefront**    | Arabic-first, static Next.js site                       | customers      |
| **Admin console** | KPIs, catalogue, inventory, sales, transfers, customers | manager, owner |
| **Branch Agent**  | Electron till on a shop PC; **sells with no internet**  | cashier        |
| **Server Agent**  | backups, weekly Excel archive, local dashboard          | head office    |
| **API**           | Cloudflare Worker (Hono) over Postgres with RLS         | the four above |

The one constraint that shaped everything: **a cashier must be able to sell when the
internet is down**, and the sale must still be the same sale head office sees later.

---

## The design in six sentences

1. Money is **integer piastres** and never a float.
2. Stock is an **append-only ledger** — on-hand is the sum of movements, never a number
   someone edits.
3. A sale is **one local transaction**: header, lines, ledger and outbox together, or not
   at all.
4. **Row-level security is the boundary**; the API reaches Postgres as a least-privilege
   role, and the privileged write paths are `SECURITY DEFINER` functions that re-check
   the caller's JWT scope.
5. **Invoice numbers are per-branch-per-device**, so two offline tills cannot collide.
6. **A backup is never rotated on failure**, and a dump is renamed into place only after
   a successful, non-empty `pg_dump`.

---

## By the numbers

|                            |                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Migrations                 | **39** (through `0037`)                                                                                     |
| API endpoints              | ~60 across auth, catalogue, sales, transfers, inventory, online orders, attendance, reports, sync, settings |
| API tests                  | **432** against a real Postgres                                                                             |
| SQL assertions             | **116** (RLS 27 · invariants 13 · transactions 59 · api_rls 27)                                             |
| Unit tests                 | **150**                                                                                                     |
| Branch-agent tests         | **57**                                                                                                      |
| Server-agent tests         | **16**                                                                                                      |
| End-to-end                 | **33 assertions across all four products**                                                                  |
| Production vulnerabilities | **0 critical, 0 high**                                                                                      |

---

## What the final phase found (and fixed)

The end-to-end script exists because unit tests cannot catch a system that is internally
consistent and broken between the pieces. It found three such defects:

1. **A new product could never reach a till.** The change feed carried only the
   seventeen transactional tables; catalogue tables (`models`, `variants`, `colors`,
   `sizes`, `categories`) were never emitted. A transfer's _stock_ synced; the till still
   refused the sale with "not in the local catalogue". Fixed by `0037`.
2. **No sale could ever sync.** The till's HTTP client never sent `X-Idempotency-Key`,
   which every non-GET request requires — so every push was refused with 400
   `IDEMPOTENCY_KEY_REQUIRED`. The unit tests inject a fake client, so this survived eight
   phases. This was the most consequential defect in the project.
3. **`api_rls` had never run.** `test:db` ran before `db:seed` in CI, so the suite started
   from an empty database and died on its first fixture. Once it could run, it found a
   fourth defect: `fn_record_attendance` reported a valid **head-office device** (whose
   branch is legitimately NULL) as `SCOPE_VIOLATION`.

The seed also did not run against migration `0014` (a duplicate-phone twin inserted before
its `duplicate_of` mark), which the E2E's from-scratch seed exposed.

---

## Security

- Production dependency tree: **1 critical + 9 high → 0 critical + 0 high**
  (`hono` 4.10.8 → 4.12.25, `zod` 3 → 4.6.6, `cross-spawn` → 7.1.1, `postcss`,
  `unzipper`, `playwright`).
- **36 high / 5 critical remain in dev dependencies only** (vitest, faker, image
  tooling). They are not loaded by the Worker or either agent, and are recorded here
  rather than rounded to zero.
- No secret is committed: every `DATABASE_URL` / `JWT_SECRET` occurrence is a reference,
  a placeholder, or the CI throwaway (`localhost`).
- `.dump` and `.xlsx` are git-ignored — a dump is the whole database in one file.

---

## Documented

- **`README.md`** — architecture diagram, prerequisites, a quick start that actually runs.
- **`docs/DEPLOYMENT.md`** — Supabase roles, Cloudflare Worker/KV/R2/secrets/Pages, the
  two agents, and a restore drill. Written against the real config.
- **`docs/USER_MANUAL.md`** — **Arabic**, for the owner and the cashier, including what to
  do when the internet is down.
- **`handoff/`** — STATE, GIT-LOG, TESTS, DECISIONS (89 decisions), QUESTIONS, this file.

---

## Honest limitations

- **The ETA submission is a stub.** It maps a sale to the document the Egyptian Tax
  Authority will receive and logs it; it sends nothing. A real integration needs a client
  id/secret, a signing certificate and a sandbox approval.
- **Nothing is deployed.** The deployment guide is unexecuted against a real account.
- **The admin console has no create endpoints** for products; a model is added through the
  database or the back-office import. The API's catalogue is read-only by decision.
- **The Server Agent targets a Windows PC** with a local `pg_dump`. It is a Node service
  that a wrapper (NSSM/`sc.exe`) runs; the installer is documented, not shipped.

---

## What to do next

1. Merge **Q13** (squash), then tag `v1.0.0` on `main` and back-merge.
2. Follow `docs/DEPLOYMENT.md` § 1–3 with your own Cloudflare and Supabase account.
3. Change the demo owner PIN (`+201011000000` / `1000`).
4. Install one till, sync it once, sell offline, sync again — and watch the pending count
   reach zero.
5. Take one backup, then **restore it**. A backup nobody has restored is a hope.
