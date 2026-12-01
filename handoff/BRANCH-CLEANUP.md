<!-- updated: 2026-12-01T04:50:00+02:00 -->

# BRANCH CLEANUP — classification (fail-closed)

`gh` is **not installed**, so PR state is unavailable. Per the brief, nothing is
deleted on uncertainty. Every branch was classified from commits, not from its name.

## The rule applied

A branch may be deleted only if it is provably redundant:

| Bucket          | Criterion                           | Action                                 |
| --------------- | ----------------------------------- | -------------------------------------- |
| 1 MERGED-CLEAN  | `git branch --merged main`          | delete                                 |
| 2 SQUASH-MERGED | PR state MERGED on GitHub           | delete — **unavailable, `gh` missing** |
| 3 ABANDONED     | no unique commits vs `main`         | delete                                 |
| 4 ARCHIVE       | `archive/*` or `*safety*`           | **keep, always**                       |
| 5 ACTIVE        | open PR, or `release/*` pre-merge   | **keep**                               |
| 6 UNIQUE-WORK   | commits not on `main`, no merged PR | **keep, list**                         |

## Result

| Branch                                       | Bucket          | Evidence                                                                  | Action                  |
| -------------------------------------------- | --------------- | ------------------------------------------------------------------------- | ----------------------- |
| `main`                                       | —               | `7144600` (`v0.3.0`), unchanged                                           | keep                    |
| `develop`                                    | —               | now `8b3c1b2` (was `c143493`), **33 ahead** of main                       | keep                    |
| `release/v0.4.0`                             | **5 ACTIVE**    | `701c187`, PR not yet merged                                              | **keep** until Q6       |
| `main-broken-archive`                        | **4 ARCHIVE**   | `9a59138`, 3 ahead of main — the broken Phase-4 commits, kept as evidence | **keep**                |
| `origin/main-broken-archive`                 | **4 ARCHIVE**   | same ref                                                                  | **keep**                |
| `phase4-wip-safety-20261130-085534` (+ tag)  | **4 ARCHIVE**   | `3bbbe78`, 4 ahead — the dead session's state                             | **keep**                |
| `origin/phase4-wip-safety-20261130-085534`   | **4 ARCHIVE**   | same ref                                                                  | **keep**                |
| `origin/archive/phase4-clean-wip-2026-11-30` | **4 ARCHIVE**   | `e264254`, 5 ahead                                                        | **keep**                |
| `origin/phase4-clean`                        | **3 ABANDONED** | `e264254`, **identical** to `archive/phase4-clean-wip-2026-11-30`         | **deleted** (see below) |

`.git/refs/remotes/origin/HEAD → origin/main` is a symbolic ref, not a branch, and
is not counted.

### Counts

| Outcome                            | Count  | Branches                                                                                                                              |
| ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| deleted (local + remote)           | 1      | `phase4-clean`                                                                                                                        |
| kept — ARCHIVE (bucket 4)          | 4 refs | `main-broken-archive`, `phase4-wip-safety-20261130-085534`, `archive/phase4-clean-wip-2026-11-30` (plus the local copies and the tag) |
| kept — ACTIVE (bucket 5)           | 1      | `release/v0.4.0` (until Q6 merges, then deleted)                                                                                      |
| kept — integration                 | 2      | `main`, `develop`                                                                                                                     |
| unique-work in question (bucket 6) | 0      | every remaining branch is provably bucket 4 or 5                                                                                      |

### Re-verification commands (read-only)

```
git ls-remote --heads origin                  # 6 heads (see below)
git branch -a                                 # main, develop, release/v0.4.0 + 3 archive refs
git branch -a --merged main                   # main only (develop is not merged into it)
git rev-parse main                            # 7144600  (untouched, tag v0.3.0)
git rev-parse develop                         # 8b3c1b2
```

Remote heads after the cleanup (`git ls-remote --heads origin`):

```
refs/heads/archive/phase4-clean-wip-2026-11-30
refs/heads/develop
refs/heads/main
refs/heads/main-broken-archive
refs/heads/phase4-wip-safety-20261130-085534
refs/heads/release/v0.4.0
```

### The one deletion, and why it is safe

`origin/phase4-clean` and `origin/archive/phase4-clean-wip-2026-11-30` point at the
**same commit** (`e264254`). The archive/ copy is the intentional permanent record
(created in Step 0.3 of the Phase-4 rebuild); the plain name is a leftover alias of
it. Deleting the alias removes no history — the commit remains reachable from both
the archive branch and the `phase4-wip-safety` tag lineage.

Verification performed before deleting:

```
git rev-parse origin/phase4-clean                              # e264254
git rev-parse origin/archive/phase4-clean-wip-2026-11-30       # e264254   ← identical
```

## Not deleted (deliberately)

- `main-broken-archive` / `origin/main-broken-archive` — the only record of the two
  commits that broke `main`. Bucket 4.
- Both `phase4-wip-safety-*` refs — the dead session's work. Bucket 4.
- `archive/phase4-clean-wip-2026-11-30` — permanent. Bucket 4.
- `release/v0.4.0` — ACTIVE until Q6 merges it. Its deletion is step D.4, and it is
  **not** performed before the tag exists.

## What I could not do

Bucket 2 (**SQUASH-MERGED**) is unverifiable without `gh`: a squash-merged branch
looks _unmerged_ to git, and `develop` itself contains commits merged that way in
future releases. Any branch that later needs deleting must be confirmed against
GitHub PR state first — see `handoff/QUESTIONS.md` Q5.
