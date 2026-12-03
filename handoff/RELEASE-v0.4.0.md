<!-- created: 2026-12-01T04:50:00+02:00 · re-verified: 2026-12-03T12:40:00+02:00 -->

# RELEASE v0.4.0 — Phase 4 (API worker)

> **STATUS: NOT YET RELEASED.** The PR exists; the merge is a human action
> (`gh` is not installed on the build machine). `v0.4.0` is deliberately **not
> tagged** and `develop` has **not** been back-merged: a tag must point at a
> commit that is on `main`, and `main` is still `7144600` (`v0.3.0`).
>
> **Re-verified 2026-12-03:** `git rev-parse origin/main` is still `7144600`.
> `release/v0.4.0` is untouched at `701c187`. Nothing in this file has changed
> because nothing has happened yet — Phase 5 (`develop` @ `3bcc8dc`) is *ahead* of
> this tag and ships in a later release.
>
> When the merge is confirmed, fill the three rows marked **→ PENDING** below.

## The release

| Field                       | Value                                                                   |
| --------------------------- | ----------------------------------------------------------------------- |
| **Version**                 | `0.4.0`                                                                 |
| **Scope**                   | Phase 4 — the Cloudflare Worker API (29 routes, 2 public)               |
| **Base**                    | `main` @ `7144600` = tag `v0.3.0` (Phase 3)                             |
| **Head**                    | `release/v0.4.0` @ `701c187`                                            |
| **PR URL**                  | `https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0` |
| **PR body**                 | `handoff/PR-v0.4.0.md`                                                  |
| **Merge strategy**          | **Squash and merge** (ADR-002 — see `handoff/QUESTIONS.md` Q4)          |
| **PR state**                | open, awaiting CI green + human squash-merge                            |
| **Squash commit on `main`** | → PENDING                                                               |
| **Tag `v0.4.0`**            | → PENDING (annotated, created **after** the merge)                      |
| **Back-merge commit**       | → PENDING (`git merge origin/main --no-ff` on `develop`)                |

## Gates on the release branch

```text
typecheck     10/10, 0 errors
lint          10/10, 0 warnings
build         2/2
test:core     150 passed
test:db       97/97  (89 + 8 api_rls)      <- at the time the release branch was cut
test:api      256 passed, 17 files, 91.64% lines / 80.26% branches
api:dev       boots clean, GET /health -> 200
```

`develop` has since moved to **313 API tests, 103 DB assertions, 90.83% lines**
(Phase 5 Part 1). Those belong to the **next** release, not to this tag — the tag
records `701c187`, and that commit's gates are the ones above.

## What ships

| Area       | Delivered                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| Bootstrap  | `wrangler.toml`, worker entry, Hono app, zod env validation that fails at boot                         |
| DB access  | `withRole` (SET LOCAL ROLE + JWT claims) post-login; `withSystem` at 3 audited pre-tenant sites (D-49) |
| Auth       | PBKDF2-SHA256 100k + bcrypt fallback + rehash, refresh rotation, logout, `/me`, lockout                |
| RBAC       | one matrix; roles re-read from the database per request                                                |
| Grants     | request/list/approve/reject/use; `FOR UPDATE` consumption                                              |
| Devices    | register / list / disable / rotate; tokens hashed at rest                                              |
| Sync       | push (idempotent), pull (≤500, cursor advanced in-transaction), cursor, heartbeat                      |
| Read       | catalogue, branches, customers                                                                         |
| Settings   | role-filtered read, version history, grant-checked publish                                             |
| Migrations | `0013` refresh_tokens + change_log triggers; `0014` device-role RLS                                    |

## After the merge — exact commands

```powershell
git fetch origin
git checkout main
git pull origin main
git rev-parse main                       # must NOT be 7144600
git tag -a v0.4.0 -m "Phase 4: API worker (256 tests, 91.6% lines)"
git push origin v0.4.0
git checkout develop
git pull origin develop
git merge origin/main --no-ff -m "chore(release): sync develop with v0.4.0"
git push origin develop
git branch -D release/v0.4.0
git push origin --delete refs/heads/release/v0.4.0
```

Expected result: `git merge-base main develop` == `git rev-parse main`, and
`git tag --list "v*"` shows `v0.3.0` **and** `v0.4.0`.

## Source archive (this session)

`dist/biggest-erp-src-20261201-v0.4.0.zip` — 1.93 MB, produced by
`scripts/package.ps1` after the Phase-5 Part 1 commits (`develop` @ `625bee7`).
`dist/biggest-erp-src-20261201.zip` (1.85 MB) is the same snapshot under the
unversioned name the script emits today.
It therefore contains **more** than `701c187` (it includes `0015`/`0016` and the
Phase-5 tests); it is a handoff snapshot, not the release artifact.

## Rollback

The tag is the rollback point: `git checkout v0.3.0` on `main` restores the
Phase-3 release, and migration `0013`/`0014` are additive (no table was dropped or
altered), so a Phase-3 application can still read a Phase-4 database.
