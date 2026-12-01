# release: v0.4.0 — Phase 4 (API worker)

**Base:** `main` (`7144600`, tag `v0.3.0`)
**Head:** `release/v0.4.0` (`701c187`)

**Open the PR here:**
`https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0`

> `gh` is not installed on the build machine, so this file is the PR body. Paste
> it into the GitHub PR form.

---

## What this release contains

Phase 4 — the Cloudflare Worker API. 29 routes, of which exactly two are public
(`POST /v1/auth/login`, `POST /v1/auth/refresh`).

| Area       | Delivered                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| Bootstrap  | `wrangler.toml`, worker entry, Hono app, zod env validation that fails at boot                                 |
| DB access  | `withRole` (SET LOCAL ROLE + JWT claims) for everything post-login; `withSystem` at 3 audited pre-tenant sites |
| Auth       | PBKDF2-SHA256 100k + bcrypt fallback + rehash, refresh rotation, logout, `/me`, 2FA stub, per-phone lockout    |
| RBAC       | one matrix; roles re-read from the database per request                                                        |
| Grants     | request/list/approve/reject/use; `FOR UPDATE` consumption                                                      |
| Devices    | register / list / disable / rotate; tokens hashed at rest                                                      |
| Sync       | push (idempotent), pull (≤500, cursor advanced in-transaction), cursor, heartbeat                              |
| Read       | catalogue, branches, customers                                                                                 |
| Settings   | role-filtered read, version history, grant-checked publish                                                     |
| Migrations | `0013` refresh_tokens + change_log triggers; `0014` device-role RLS                                            |

## Gates (all green on this branch)

```
typecheck     10/10, 0 errors
lint          10/10, 0 warnings
build         2/2
test:core     150 passed
test:db       97/97  (89 + 8 api_rls)
test:api      256 passed, 17 files, 91.64% lines / 80.26% branches
api:dev       boots clean, GET /health -> 200
```

## Security fixes carried in this release

| Severity | Fix                                                                                    |
| -------- | -------------------------------------------------------------------------------------- |
| **P0**   | Attendance branch authority came from the request payload → now from the JWT only      |
| **P0**   | RBAC trusted JWT roles → now intersected with a live `user_roles` read                 |
| **P0**   | `sync.ts` was truncated (would not parse) → rewritten in full                          |
| **P1**   | Owner-role `withSystem` at 13 sites → 3 audited pre-tenant sites                       |
| **P1**   | `.dev.vars` (real `JWT_SECRET`) was packaged into the source zip → excluded + verified |

## Why squash-merge

`develop` carries the two commits of an aborted session (`7ba3d61`, `9a59138`),
preserved there deliberately for forensic reference (see
`handoff/GIT-SURGERY.md`). A squash-merge keeps `main` to one commit per release
and guarantees those never reach it. This is ADR-002.

## Reviewer checklist

- [ ] CI green (`gates`, `smoke`, `security`)
- [ ] `git log --oneline origin/main..release/v0.4.0` shows only this release
- [ ] No secret in the diff (`git diff main...release/v0.4.0 | grep -i 'secret\|password'` → only placeholders)
- [ ] `CHANGELOG.md` reads correctly
- [ ] Then: **Squash and merge**, tag `v0.4.0` on `main`, back-merge to `develop`

Full report: `handoff/HANDOFF-TO-REVIEWER.md`.
