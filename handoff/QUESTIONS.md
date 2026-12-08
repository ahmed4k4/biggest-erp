<!-- updated: 2026-12-05T09:30:00+02:00 -->

# QUESTIONS — open questions for the reviewer

> **Status after prompt #12 (Phase 9).** Q10 is **RESOLVED** (the `v0.8.0` PR was
> squash-merged and tagged, and the CI pnpm mismatch that was blocking it is fixed).
> **Q11 is the only item that needs you**: the Phase-9 release PR is open and `gh` is
> not installed here, so the merge cannot be performed from this machine.

---

## Q13 (BLOCKING — human action) — merge the final `v1.0.0` release PR

**URL:**

```
https://github.com/ahmed4k4/biggest-erp/compare/main...release/v1.0.0
```

**Exact steps:**
1. Open the URL and create the PR. Title:
   `release: v1.0.0 — final release: verified, documented, ready`. Body:
   `handoff/PR-v1.0.0.md`.
2. Wait for CI green — `gates`, `smoke`, `security`.
3. **Squash and merge** (ADR-002).
4. Reply **"PR merged"**.

**What this release is.** The last phase added no business logic. It proved the system
works end to end (and found two defects that made it *not* work: a new product could
never reach a till, and no sale could ever sync), wrote the production guide and the
Arabic user manual, and closed every critical and high vulnerability in the production
dependency tree.

**After the merge:** tag `v1.0.0` on `main`, back-merge into `develop`, and delete
`release/v1.0.0`. Then the project is ready for the owner's own deployment —
`docs/DEPLOYMENT.md`, which has **not** been executed against a real account.

---

## Q12 (RESOLVED 2026-12-08) — merge the `v0.10.0` release PR

> **RESOLVED 2026-12-08.** `origin/main` moved to `f4b81a5` ("Release/v0.10.0 (#7)", a
> squash commit). `v0.10.0` was tagged on `main` and pushed; `develop` was
> back-merged (`--no-ff`) and `release/v0.10.0` deleted on the remote. Kept below for
> the record.

**URL:**

```
https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.10.0
```

<!-- Original Q12 text follows, for the record. -->

**Exact steps:**
1. Open the URL and create the PR. Title:
   `release: v0.10.0 — Phase 10 (Server Agent & Hardware)`. Body: `handoff/PR-v0.10.0.md`.
2. Wait for CI green — `gates`, `smoke`, `security`.
3. **Squash and merge** (ADR-002).
4. Reply **"PR merged"**.

**What happens next.** The next session tags `v0.10.0` on `main`, back-merges, and
cuts `release/v0.11.0` (Phase 11: Final Polish & Production). `v0.10.0` is **not**
tagged now — a tag must point at a commit that exists on `main`.

**CI note.** This branch fixes the build crash that made the `v0.9.0` PR red: the
`next/font/google` loader fetched from `fonts.gstatic.com` at build time and got
`null` on the runner (D-87). Fonts are local files from `@fontsource/*` now, so a
build needs no network.

## Q11 (RESOLVED 2026-12-08) — merge the `v0.9.0` release PR

> **RESOLVED 2026-12-08.** `origin/main` moved to `f424c52`
> ("Release/v0.9.0 (#6)", a squash commit). `v0.9.0` was tagged on `main` and
> pushed; `develop` already contained the squash, so no separate back-merge was
> needed; `release/v0.9.0` was deleted on the remote. Kept below for the record.
>
> **The PR was red for two reasons worth remembering.** The `gates` job failed on
> `@biggest/server-agent` — a placeholder package with no build script and no entry
> point, so `turbo run build` had nothing to run. Behind it sat the font crash: the
> google loader fetched from `fonts.gstatic.com` at build time and got `null` on the
> runner. Both are fixed in this session (D-85, D-87).

**URL:**

```
https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.9.0
```

**Exact steps:**

1. Open the URL and create the PR. Title:
   `release: v0.9.0 — Phase 9 (Admin Dashboard)`. Body: `handoff/PR-v0.9.0.md`.
2. Wait for CI green — `gates`, `smoke`, `security`.
3. **Squash and merge** (ADR-002).
4. Reply **"PR merged"**.

**What happens next.** The next session tags `v0.9.0` on `main`, back-merges, and
cuts `release/v0.10.0`. `v0.9.0` is **not** tagged now — a tag must point at a
commit that exists on `main`.

## Q10 (RESOLVED 2026-12-05) — merge the `v0.8.0` release PR

> **RESOLVED.** `origin/main` moved to `ededda4` (squash commit, single parent
> `3cfe597`). `v0.8.0` was tagged on `main`, `develop` was back-merged, and
> `release/v0.8.0` was deleted locally and on the remote. Kept below for the record.
>
> The PR was blocked by a CI failure first: both `pnpm/action-setup` steps pinned
> `version: 9` while `package.json` declares `packageManager: pnpm@10.20.0`, which
> action-setup treats as fatal. The `version` key is now gone, so the action reads
> `packageManager` — one source of truth, the same field corepack uses.

**Exact steps (as issued):**

1. Open the URL and create the PR. Title:
   `release: v0.7.0 — Phase 7 (Storefront)`. Body: `handoff/PR-v0.7.0.md`.
2. Wait for CI green — `gates`, `smoke`, `security`.
3. **Squash and merge** (ADR-002). GitHub's generated title is fine — the merge
   *type* is what matters.
4. Reply **"PR merged"**.

**What happens next.** The next session tags `v0.7.0` on `main`, back-merges, and
cuts `release/v0.8.0`. `v0.7.0` is **not** tagged now — a tag must point at a
commit that exists on `main`.

## Q8 (RESOLVED 2026-12-04) — merge the `v0.6.0` release PR

> **RESOLVED.** `origin/main` moved to `f52a5c` (squash commit, single parent).
> `v0.6.0` was tagged on `main`, `develop` was back-merged (`0e3e230`), and
> `release/v0.6.0` was deleted locally and on the remote. Kept below for the record.

**Exact steps (as issued):**

1. Open the URL and create the PR. Title:
   `release: v0.6.0 — Phase 6 (Returns, Reports, Pickup)`. Body:
   `handoff/PR-v0.6.0.md`.
2. Wait for CI green — `gates`, `smoke`, `security`.
3. **Squash and merge** (ADR-002).
4. Reply **"PR merged"**.

## Q7 (RESOLVED 2026-12-03) — merge the `v0.5.0` release PR

Merged as squash commit **`ae99566`** (single parent `0c705b7`). `v0.5.0` was
tagged on `main`, `develop` was back-merged (`ba12fd1`), and `release/v0.5.0` was
deleted locally and on the remote.

**For the record:** GitHub titled it `Release/v0.5.0 (#2)` rather than the
`release: v0.5.0 …` the brief expected. I verified the *shape* — one parent, not a
merge commit — before tagging, which is the property ADR-002 requires; the title is
cosmetic.

## Q6 (RESOLVED 2026-12-03) — merge the `v0.4.0` release PR

> **RESOLVED 2026-12-03.** `origin/main` moved to `0c705b7`, a squash commit with a
> single parent (`7144600`). `v0.4.0` was tagged on `main`, `develop` was
> back-merged (`4190e91`), and `release/v0.4.0` was deleted locally and on the
> remote. Kept below for the record.

**URL:**

```
https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0
```

**Exact steps:**

1. Open the URL above and create the PR. Title:
   `release: v0.4.0 — Phase 4 (API worker)`. Body: `handoff/PR-v0.4.0.md`.
2. Wait for CI to go green — the three workflows `gates`, `smoke`, `security`.
3. Choose **Squash and merge** (do not "Create a merge commit" — see Q4).
4. Reply **"PR merged"** in the next session.

**What happens after you reply.** The next session runs, in this order:

```powershell
git fetch origin
git checkout main
git pull origin main
# must NOT be 7144600 anymore:
git rev-parse main
git tag -a v0.4.0 -m "Phase 4: API worker (256 tests, 91.6% lines)"
git push origin v0.4.0
git checkout develop
git pull origin develop
git merge origin/main --no-ff -m "chore(release): sync develop with v0.4.0"
git push origin develop
git branch -D release/v0.4.0
git push origin --delete refs/heads/release/v0.4.0
```

**Nothing in Part A–C or E depends on this.** The tag was deliberately **not**
created — `v0.4.0` must point at a commit that exists on `main`, and `main` is
still `7144600` (`v0.3.0`).

---

## Q2 (RESOLVED — Option C) — the inventory ledger is unwritable by `authenticated`

**Question asked.** `inventory_movements` is append-only with no INSERT policy, and
every ledger-writing trigger is `SECURITY INVOKER`. Under `SET LOCAL ROLE
authenticated` (D-49) a sale posts its header, the first line fires the ledger
write, and the transaction dies with `42501`. Options A (INSERT policy), B
(SECURITY DEFINER triggers) and C (one orchestrator function) each changed a
security property, so the choice was escalated.

**Answer taken: Option C.** Implemented as migration `0016_security_definer_orchestrators.sql`
— seven `SECURITY DEFINER` functions (`fn_post_sale`, `fn_cancel_sale`,
`fn_create_transfer`, `fn_transfer_approve`, `fn_transfer_ship`,
`fn_transfer_receive`, `fn_transfer_cancel`) plus four scope helpers. Identity
comes from `auth.jwt()` only, `EXECUTE` is revoked from `PUBLIC` and granted to
`authenticated`, and the ledger is still written by the Phase-3 triggers running
as the same owner. Recorded as **D-54**; the role choice is recorded in the same
entry.

**Proof it is fixed.**

| Claim                                 | Proof                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| a sale posts through the API          | `tests/sales.test.ts > posts a sale and derives the totals in the database`                     |
| a transfer posts through the API      | `tests/phase5-smoke.test.ts > POST /v1/transfers creates a DRAFT transfer`                      |
| the ledger stays unwritable           | `api_rls.sql` ASSERT 11 — direct `INSERT INTO inventory_movements` as `authenticated` → `42501` |
| scope is enforced inside the function | `api_rls.sql` ASSERT 9 — cross-branch and cross-company both raise `SCOPE_VIOLATION`            |
| grants are locked down                | `api_rls.sql` ASSERT 13 / 14 — no `PUBLIC`, `authenticated` present, on all six                 |
| cancel restores exactly once          | `api_rls.sql` ASSERT 10 — stock returns by the sold qty, a second cancel is `ALREADY_CANCELLED` |
| the device path posts too             | `tests/sync.test.ts > sync push — sales and transfers (Phase 5)` (6 cases)                      |

**Second blocker found while unblocking Q2 (now fixed and recorded):** both
orchestrators wrote the raw `user_id` claim into a column that is a foreign key to
`users`. A **device** token's `user_id` is a `devices.id`, so every sync sale/transfer
failed with a foreign-key error — as a 500. Fixed in D-57: the claim is resolved to a
user **or** a device inside the tenant, and the person-shaped column is left NULL for
a device. Proof: `tests/sync.test.ts > applies a pushed sale` and
`> applies a pushed transfer`.

**Third defect (D-55):** the first `fn_post_sale` allocated the invoice number
_before_ validating the sale, and the sequence is not rollback-safe, so each rejected
sale burned a number and the retry collided on `sales_invoice_number_uq`. Proof that
the reorder works: the same six sync cases, red before the change, green after.

---

## Q1 (resolved) — auth hashing

Argon2id cannot run on Workers (10 ms CPU cap; the WASM package diverges under
Node/vitest). **Option A chosen:** PBKDF2-SHA256 100k via WebCrypto, bcrypt rows
verify and rehash on login. Recorded as D-47.

## Q3 (non-blocking) — enable branch protection

`docs/GIT-PROTECTION.md` describes the settings; they need a repository admin to
apply them. Until then a direct push to `main` bypasses the PR gate that ADR-002
depends on.

## Q4 (ANSWERED) — squash-merge-only

`develop` contains two commits from an aborted session (`7ba3d61`, `9a59138`)
preserved deliberately for forensic reference. A squash-merge keeps `main` at one
commit per release and guarantees they never reach it, so **the release PR must be
squash-merged**, never merge-committed. This is ADR-002 and it is a standing rule,
not an open question.

## Q5 (ANSWERED) — branch cleanup, bucket 2 unverifiable without `gh`

`gh` is not installed, so a branch that was **squash**-merged looks _unmerged_ to
git and cannot be detected locally. The cleanup therefore failed closed: only
branches provably redundant were removed, and every ambiguous branch was kept and
listed in `handoff/BRANCH-CLEANUP.md`.

**Unique-work branches that remain and were deliberately not deleted:**

| Branch                                                | Why it stays                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| `main-broken-archive` (+ remote)                      | the only record of the two commits that broke `main`; forensic evidence |
| `phase4-wip-safety-20261130-085534` (+ tag, + remote) | the dead session's state; the FORENSIC report cites it commit by commit |
| `archive/phase4-clean-wip-2026-11-30`                 | permanent archive of the Phase-4 rebuild                                |
| `release/v0.4.0`                                      | active until Q6 is merged                                               |

One branch was deleted: `origin/phase4-clean`, byte-identical to
`archive/phase4-clean-wip-2026-11-30` (`e264254`), so no history was lost.

**After Q6 merges**, `release/v0.4.0` becomes deletable (the D.4 command block
above).
