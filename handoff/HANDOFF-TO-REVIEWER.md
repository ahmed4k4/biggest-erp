<!-- updated: 2026-11-30T19:05:00+02:00 -->

# HANDOFF TO REVIEWER — Phase 4

**Status: Phase 4 complete. Tagged `phase4-done`. Not merged to `main` (that is a
release-PR step, per ADR-001).**

---

## 1. State

| Field             | Value                                                      |
| ----------------- | ---------------------------------------------------------- |
| phase             | 4 — API worker: **COMPLETE**                               |
| branch            | `develop` · `main` = `7144600`, tag `v0.3.0`               |
| last completed    | P — packaging (`docs/API.md`, PROGRESS, zip)               |
| next item         | Prompt #5 — Phase 5 write endpoints                        |
| blocked_by        | none                                                       |
| safe_to_resume_at | `services/api/src/routes/` (migrations continue at `0015`) |
| tag               | `phase4-done`                                              |

**Verified right now:** typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 ·
test:db 97/97 · test:api 256 passed (91.64% lines) · `wrangler dev` boots,
`GET /health` 200.

## 2. Safety branches and recovery

| Name                                               | What it is                           |
| -------------------------------------------------- | ------------------------------------ |
| `phase4-wip-safety-20261130-085534` (branch + tag) | the dead session's state, untouched  |
| `archive/main-broken-2026-11-30` (tag)             | the broken `main` before the rebuild |
| `main-broken-archive` (branch)                     | the same, as a branch                |
| `archive/phase4-clean-wip-2026-11-30` (branch)     | the first rebuild attempt            |

Recovery instructions: `handoff/RECOVERY.md` (re-derive state in < 5 min).
History surgery: `handoff/GIT-SURGERY.md`.

## 3. Forensic summary

| #   | Disaster                                                               | Status       | Where fixed                                                                      |
| --- | ---------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------- |
| F1  | BOM corruption of 22 files via PowerShell `ConvertTo-Json` (`9a59138`) | **FIXED**    | `671ac3e` + hook                                                                 |
| F2  | `sync.ts` truncated twice; `/pull` `/cursor` `/heartbeat` absent       | **FIXED**    | 4 endpoints written, router closed, branch authority moved from payload to token |
| F3  | RBAC middleware trusted JWT roles only                                 | **FIXED**    | roles now intersected with `user_roles` per request (D-48)                       |
| F4  | `withSystem` (owner role) at 13 sites                                  | **FIXED**    | 3 audited pre-tenant sites remain (D-49)                                         |
| F5  | Phase-2/3 frozen SQL edited (`0005`, `0006`, seed)                     | **FIXED**    | restored byte-identically to `phase3-done`; `git diff` is empty                  |
| F6  | Phantom `0012_*.sql` referenced in PROGRESS                            | **FIXED**    | D-44; first migration is `0013`                                                  |
| F7  | Duplicate `change_log` trigger on `sale_lines`                         | **RESOLVED** | `0013` never had it; it came from the dropped `0014`–`0021` pile                 |

**Also found and fixed (pre-existing, not from the dead session):**
`packages/i18n/src/dictionaries/en.ts` had a user-visible `branchesâ€¦` instead of
`branches…`, dating from the first commit. Repaired, plus the same artefact in a
schema comment.

## 4. Test results

| Command                                      | Result                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm typecheck`                             | ✅ 10/10, 0 errors                                                       |
| `pnpm lint`                                  | ✅ 10/10, 0 warnings                                                     |
| `pnpm build`                                 | ✅ 2/2                                                                   |
| `pnpm test:core`                             | ✅ 150 passed                                                            |
| `pnpm test:db`                               | ✅ 97/97 (89 + 8 `api_rls`)                                              |
| `pnpm --filter @biggest/api test --coverage` | ✅ 256 passed, 17 files — 91.64% lines / 80.29% branches / 93% functions |
| `wrangler dev` + `GET /health`               | ✅ boots clean, returns 200 `{status:"ok"}`                              |
| `node scripts/check-bom.mjs`                 | ✅ clean; hook verified by an actually-rejected commit                   |
| `node scripts/verify-zip.ps1`                | ✅ 0 secret leaks, source + `api_rls.sql` + handoff present              |

## 5. Safety findings (§4 of the brief)

| Check                                        | Result                                                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A. `withSystem` call sites                   | **3** (login lookup, refresh-token lookup, attendance FK write) — each documented in code and in D-49. Was 13. |
| B. `claims.app_metadata.roles` in middleware | none as a sole authority — the only use is one half of an intersection with a fresh `user_roles` read          |
| C. Routes without `requireAuth`              | **2 of 29** — `POST /v1/auth/login`, `POST /v1/auth/refresh`, both public by design                            |
| D. `company_id`/`branch_id` from input       | none — no schema accepts either; the generated inventory and `scripts/security-review.ps1` assert it           |

## 6. Git log (`origin/main..develop`)

```
a07dbea phase4(tests): add api_rls.sql (8 blocks) and 4 RLS-through-API HTTP tests
bd3fc59 phase4(security): reduce withSystem to 3 audited pre-tenant sites (D-49)
7487380 phase4(tests): 252 API tests, 91.58% lines / 80.26% branches; fix catalog route namespace
c9ee0d0 fix(i18n): repair cp1252-double-encoded characters in en dictionary and inventory comments
05239ca phase4(auth): route login through pin.ts and rehash legacy bcrypt on success
ebc2d46 phase4(auth): PBKDF2-SHA256 100k via WebCrypto + bcrypt fallback + rehash-on-login (D-47)
4072a70 phase4(sync): add 0014 device sync policies, fix sync.ts, RBAC reads roles from DB
73ea706 chore(git): adopt simplified git-flow + document branch protection
d640403 merge(safety): preserve dead-session work for forensic reference (not for release)
e264254 phase4(docs): mark state blocked on PIN-hash decision, record Q1
837644e phase4(B): env validation, withRole/withSystem db client, RFC7807 errors, logger, tokens, worker globals
97ef51d phase4(docs): record D-44 (no 0012), D-45 (tests colocated), D-46 (BOM hook)
9198cf2 phase4(docs): create handoff folder - STATE, FORENSIC, RECOVERY, DECISIONS, TESTS, GIT-LOG, INVENTORY
671ac3e phase4(chore): strip BOM from 22 text files, add .gitattributes and BOM hook
3bbbe78 phase4-wip: preserve dead-session state (audited, not to be merged)
9a59138 phase4(C/D/F/G/H/I/J/K): auth, grants, devices, sync, read endpoints, settings, middleware stack
7ba3d61 phase4(A/B/E/L): worker bootstrap, withRole db client, RBAC matrix, migration 0013 (refresh_tokens + change_log population)
ac6fedf phase3: final RESUME_POINT refresh
```

> The first entries are the dead session's two commits, merged in by §0.4 for
> forensic reference. They are superseded by the rebuild commits below them.

## 7. Inventory

`services/api/src` — 33 files: app/env/index, `db/client` (`withRole`), `lib/`
(errors, logger), `auth/` (routes, middleware, pin, tokens, users, brute-force),
`rbac/` (matrix, middleware), `middleware/` (errors, idempotency, logging,
rate-limit, request-id, validation), `routes/` (sync, grants, devices, catalog,
branches, customers, settings), `schemas/`.

`services/api/tests` — 17 test files, 256 tests. `supabase/tests` — 5 SQL suites
including the new `api_rls.sql`. Full table: `handoff/INVENTORY.md`.

## 8. Decisions

- **D-44** — no `0012`; the first Phase-4 migration is `0013`.
- **D-45** — API tests at `services/api/tests/`, SQL at `supabase/tests/`.
- **D-46** — BOM prevention by `.gitattributes` + pre-commit hook + `strip-bom.mjs`.
- **D-47** — PIN hashing is PBKDF2-SHA256 100k via WebCrypto; bcrypt verifies and rehashes (a: Workers ceiling, b: rehash on login, c: unknown formats rejected).
- **D-48** — RBAC roles come from the database, intersected with the token's.
- **D-49** — `withSystem` limited to 3 audited pre-tenant sites.
- **D-50** — login lockout: 5 per phone per 15 minutes.
- **D-51** — sync batch > 100 → `413 BATCH_TOO_LARGE`.
- **D-52** — RFC 7807 everywhere, SQLSTATE mapped once.
- **D-53** — `X-Idempotency-Key` mandatory on writes.
- **D-54** — simplified git-flow (ADR-001).
- **D-55** — migration `0014` adds device-role RLS for the sync tables.

## 9. Open questions

None blocking. One recorded limitation: the login lockout is per _phone_, so a
distributed attacker rotating phones stays under it. A per-ASN bucket is a Phase-6
item (D-50), not a Phase-4 one.

## 10. Three-critic results

**A — Security.**

| Defect                                                                             | Severity | Action                                                                                       |
| ---------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| RBAC trusted JWT roles (a demotion did not take effect)                            | **P0**   | Fixed (D-48) + `tests/rbac-live.test.ts` revokes a role and proves the same token is refused |
| `withSystem` at 13 sites, incl. `/me`, `/logout`, 2FA                              | **P0**   | Fixed (D-49); 3 pre-tenant sites remain, each documented                                     |
| Sync attendance took `branch_id` from the payload                                  | **P0**   | Fixed: branch/company/device now come from the token; the payload cannot name another branch |
| A device could not advance its cursor or punch in at all (no device-role policies) | **P1**   | Fixed in migration `0014`                                                                    |
| `.dev.vars` (real `JWT_SECRET`) was packaged into the zip                          | **P1**   | Fixed: excluded in `package.ps1` + `scripts/verify-zip.ps1` asserts 0 leaks                  |
| PIN comparison constant-time; refresh token stored hashed                          | —        | Verified: `timingSafeEqual` for PIN, SHA-256 at rest for refresh/device tokens               |
| Any endpoint reachable without auth                                                | —        | Exactly two, both auth-by-design (login, refresh) of 29 routes                               |

**B — Correctness.**

| Question                                           | Evidence                                                                                                                                                                                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is idempotency truly idempotent under concurrency? | `sync_outbox.client_id` is the primary key and the claim is `INSERT … ON CONFLICT DO NOTHING RETURNING` — one statement decides the race in the database. `tests/sync.test.ts` re-pushes the same 20 entries and asserts 20 `ALREADY_APPLIED` |
| Does `withRole` always close the transaction?      | `sql.begin()` commits on resolve and rolls back on throw, including a throw from `fn`'s own `finally`                                                                                                                                         |
| Does grant use really consume under `FOR UPDATE`?  | Yes — `WITH locked AS (SELECT … FOR UPDATE) UPDATE … greatest(uses_remaining-1,0)`                                                                                                                                                            |
| Does `change_log` cover every Phase-3 table?       | 13 triggers from `0013`; `cashbox_sessions` emits via `cash_movements`                                                                                                                                                                        |
| Sync batch atomicity                               | A single invalid entry fails the whole push (Phase-3 `fn_attendance_no_double_in`), which is the intended all-or-nothing contract                                                                                                             |

**C — Architecture.**

| Question                                             | Answer                                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Is the RBAC matrix the single source of truth?       | Yes — one `ROLE_PERMISSIONS` map; no route has an ad-hoc role check                                            |
| Is `change_log` the only path a device learns state? | Yes — pull reads `change_log`; a device has no other read grant on the business tables                         |
| Are env vars validated at boot?                      | Yes — `parseEnv` throws `EnvValidationError` listing every problem; `index.ts` returns 503 rather than booting |
| Is everything under `/v1`?                           | Yes, except `GET /health` (intentionally unversioned, unauthenticated, no data)                                |
| Does anything regress Phase 2/3?                     | `test:db` 97/97 and `test:core` 150 — both green; frozen SQL byte-identical to `phase3-done`                   |

## 11. Next item

Phase 5 — implement the write endpoints for sales, transfers, cashbox close,
attendance corrections and online orders, with the same RLS-through-API test
pattern and a device-role policy migration for each new table.
