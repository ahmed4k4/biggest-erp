<!-- updated: 2026-11-30T09:05:00+02:00 -->

# FORENSIC — dead-session diagnosis

Session under investigation: the aborted Phase-4 run that ended 2026-11-29,
leaving commits `7ba3d61` and `9a59138` plus 18 uncommitted files. Preserved
verbatim on branch `phase4-wip-safety-20261130-085534` (commit `3bbbe78`).

Status legend: **FIXED** (repaired on `phase4-clean`, commit named) · **PENDING**
(not yet repaired) · **NOT REPRODUCED** (claimed but not observed).

---

## F1 — BOM corruption of 22 text files via PowerShell `ConvertTo-Json`

**What happened.** Commit `9a59138` rewrote `package.json` (and touched 21 other
manifests/configs) with a PowerShell JSON round-trip. Evidence in the diff:

```
-{                                  →  +﻿{
-  "description": "… a men's …"   →  +    "description": "… a men\u0027s …"
-  "node": ">=20.9.0"              →  +    "node": "\u003e=20.9.0"
```

A leading `EF BB BF` plus `\uXXXX` escapes plus 4-space re-indent. `JSON.parse`
rejects a leading U+FEFF, so **`pnpm build`, `pnpm test:core` and `pnpm test:api`
all died with `SyntaxError: Unexpected token '﻿'`** before running a single test.

**Blast radius measured.** 23 of 26 hand-found candidates were BOM'd; the
migration journal was the only one deliberately left alone.

**Fix.** `node scripts/strip-bom.mjs` removed the 3-byte prefix from 22 files.
Proof it touched nothing else: `git diff --cached --numstat` shows **`1 1`** for
every stripped file — one line replaced, zero content lines altered. Root
`package.json` legitimately shows `4 1` because it also gained three scripts.

**Prevention.** `.gitattributes` (`eol=lf`), `scripts/check-bom.mjs` (rejects any
staged file starting `EF BB BF`), installed as `.git/hooks/pre-commit` by
`pnpm prepare` → `scripts/install-hooks.mjs`. **Verified by an actual rejected
commit**, not by reading the code.

**Status:** FIXED — `671ac3e`.

---

## F2 — `sync.ts` truncated twice; `/pull`, `/cursor`, `/heartbeat` missing

**What happened.** The committed `sync.ts` stopped mid-statement at line 269
(`VALUES (`), and the working-tree copy stopped at 303 (end of
`insertAttendance`) — neither closed the router. `tsc` reported
`src/routes/sync.ts(303,1): error TS1128`. Because `app.ts` mounts
`syncRoutes`, and `export const syncRoutes` was never terminated, the app module
could not evaluate.

**Also missing:** `GET /v1/sync/pull`, `GET /v1/sync/cursor`,
`POST /v1/sync/heartbeat` — three of the four brief-mandated endpoints.

**Fix approach.** Not a byte copy. `sync.ts` is rewritten whole from the brief
(§6-H) against the **phase3-done** schema, and only when `pnpm --filter
@biggest/api typecheck` exits 0.

**Status:** FIXED - sync.ts rewritten whole (all four endpoints, router closed, insertAttendance back inside it); the branch authority was moved from payload to token. Commit: phase4(sync).

---

## F3 — RBAC middleware trusts JWT roles only

**What happened.** `rbac/middleware.ts` carries a comment stating it "reads the
caller's roles from the verified JWT _and_ re-reads them from the database", but
the body is:

```ts
const roles = claims.app_metadata.roles ?? [];
if (!hasAnyPermission(roles, permission)) { … }
```

No DB read exists. A user demoted in `user_roles` keeps elevated access until the
(15-minute) access token expires — and DB revocation never lands at all for a
token minted before the change.

**Fix approach.** `loadRoles(userId)` selects `user_roles`, cached per request in
a Hono context var (not per session). Prove it: change a role in the DB mid-test
and assert the _next_ request reflects it.

**Status:** FIXED - middleware now intersects token roles with a per-request user_roles read. Commit: phase4(security). Verified by tests/rbac-live.test.ts (role revoked mid-session -> 403 on the same token).

---

## F4 — `auth/routes.ts` uses `withSystem` (`SET LOCAL ROLE postgres`) in 13 places

**What happened.** `withSystem` does `SET LOCAL ROLE postgres`, i.e. the owner,
i.e. **RLS bypassed**. Login legitimately needs a pre-tenant lookup (the tenant is
not known until the phone resolves), but the same bypass was used for `/me`,
`/refresh`, `/logout` and both 2FA routes — all of which _do_ know the tenant.

**Fix approach.** Keep `withSystem` **only** for pre-tenant identity resolution,
enclosed in one named helper with a comment and a DECISIONS reference. Everything
after login goes through `withRole`. Evidence question: does any policy depend on
the owner role? (The R2/R7 work answers this with `test:db`.)

**Status:** FIXED - 13 sites reduced to 3 audited pre-tenant sites (D-49); the full API suite stayed green after the move, proving the Phase-2/3 policies already permit what those routes need. Commit: phase4(security).

---

## F5 — Phase-2/3 frozen SQL edited (`0005_rls.sql`, `0006_roles.sql`, `seed/index.ts`)

**What happened.** Uncommitted diffs added `app_has_role(text)` to `0005`, a
grant for it in `0006`, and a 42-line change in `seed/index.ts`. The brief
forbids touching Phase-2/3 schema. (The DB test suite passes **with** them, so
they may be harmless — but they were never declared, reviewed or migrated.)

**Fix approach.** On `phase4-clean` these files are **byte-identical to
`phase3-done`** simply because the branch starts there. R7 proves it with
`git diff --stat phase3-done -- <paths>` (must be empty) and a green `test:db`.

**Status:** FIXED-BY-CONSTRUCTION — verified in R7.

---

## F6 — PROGRESS.md referenced a `0012_*.sql` that never existed

**What happened.** `RESUME_POINT.safe_to_resume_at` said
`packages/db/drizzle/0012_*.sql (Phase 4 migrations start here)`. No such file
has ever existed in the repo, in git history, or in any dump. The first Phase-4
migration is `0013`.

**Consequence avoided.** A resumed session would either create a pointless `0012`
or apply `0013` twice in spirit. It also explains why `_migrations` jumps
`0011 → 0013`.

**Status:** FIXED — recorded as D-44.

---

## F7 — Duplicate `change_log` trigger on `sale_lines` (15 rows, expected 14)

**What happened.** In the wrecked DB, `pg_trigger` shows `sale_lines` carrying two
non-internal change-log triggers; the other twelve Phase-3 tables carry one, and
`change_log` itself carries an append-only guard. The stray trigger was created by
the unreviewed `0014`–`0021` pile, not by `0013`.

**Fix approach.** `0013` is the only Phase-4 migration that survives the rebuild.
R6 checks `0013` for the duplicate and, if present, lands **one new migration**
`0014_fix_duplicate_trigger.sql` (the DB already applied `0013`, so amending it
would be a lie). Test: insert one `sale_lines` row → exactly one `change_log` row.

**Status:** RESOLVED WITHOUT A FIX MIGRATION - 0013 never had the duplicate; it came from the unreviewed 0014-0021 pile, which was dropped in the merge. 0014 is now used for the device-role policies that sync actually needed. Verified: pg_policy shows one trigger per table.

---

## F8 — Other litter found in the wreckage (not carried over)

- `d.sql` at repo root (a scratch RLS probe, untracked).
- `services/api/tests/zz-one.test.ts`, `zz-runtime.test.ts` — debug scratch files.
- `db/client.ts` shipped `logger.error("db.device_claim_probe", {… claims …})` on
  every device request — a debug probe leaking `company_id`/`branch_id` to logs.
- Eight unreviewed migrations `0014`–`0021` (device-policy churn) with filenames
  that show four failed attempts at the same idea.
- Comments paraphrased into a different voice than the rest of the codebase.

**Resolution:** none of these enter `phase4-clean` unless re-derived from the
brief on purpose.
