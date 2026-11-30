<!-- updated: 2026-11-30T18:45:00+02:00 -->

# GIT SURGERY — steps 0.1–0.6

Performed **before any code was written** this session, to get the history back to
a releasable shape.

## The problem

```
origin/main  9a59138  ← BROKEN: BOM'd manifests, truncated sync.ts
             7ba3d61
phase3-done  7144600  ← last tagged, passing release
develop      e264254  ← 5 commits ahead of phase3-done, but not on main
```

Three parallel lines, `main` holding two commits that could not build.

## What was done

### 0.1 — Preserve the broken main

```bash
git tag -a archive/main-broken-2026-11-30 -m "Broken Phase-4 commits preserved for reference"
git push origin archive/main-broken-2026-11-30
git branch main-broken-archive
git push origin main-broken-archive
```

→ **`archive/main-broken-2026-11-30`** (tag) and **`main-broken-archive`** (branch),
both pushed. The evidence survives.

### 0.2 — Rebuild main from the last good release

```bash
git checkout -B main phase3-done          # 7144600
git tag -a v0.3.0 -m "Phase 3 complete: 15 invariants + 89 db tests + deterministic seed"
git push origin v0.3.0                     # ok
git push origin main                       # rejected: non-fast-forward (expected)
git push --force-with-lease=main:9a59138 origin main
```

→ `main` = `7144600`, tag `v0.3.0` pushed. The force-push was **leased** to the
exact old tip (`9a59138`), so it could not overwrite anything nobody had seen.

### 0.3 — Rename the integration branch

```bash
git push origin phase4-clean:refs/heads/archive/phase4-clean-wip-2026-11-30
git branch -m phase4-clean develop
git push -u origin develop
```

→ **`archive/phase4-clean-wip-2026-11-30`** keeps the old name; `develop` is the
working branch.

### 0.4 — Merge the safety branch for reference

```bash
git merge --no-ff phase4-wip-safety-20261130-085534 \
  -m "merge(safety): preserve dead-session work for forensic reference (not for release)"
```

Eight conflicts, all resolved in favour of `develop` (`--ours`). The merge brought
back the dead session's files; they were then **reviewed**, and:

- `sync.ts` — kept the _structure_, fixed the truncated tail, moved `insertAttendance`
  back inside the router, and removed a security defect (branch authority was read
  from the payload).
- `0005_rls.sql`, `0006_roles.sql`, `seed/index.ts` — **restored byte-identically** to
  `phase3-done` (`git checkout phase3-done -- …`), undoing unreviewed edits to frozen
  Phase-2/3 files.
- Migrations `0014`–`0021` — removed from the index. They were eight unreviewed
  attempts at the same policy change; the one that is actually needed is re-derived
  below as a single, commented `0014`.
- `d.sql`, `zz-*.test.ts` — scratch files, removed.

The merge commit therefore records the _decision_ (what was salvaged and what was
not) rather than a blind import.

### 0.5 — Branch protection

Documented in **`docs/GIT-PROTECTION.md`** (settings + a one-line `gh api` command).
Not applied automatically: it needs repository-admin credentials.

### 0.6 — ADR

**`docs/adr/ADR-001-git-flow.md`** — simplified git-flow: `main` releases only,
`develop` integration, `feature/*` short-lived, `hotfix/*` for released code,
`archive/*` permanent forensic copies; commits are one deliverable each.

## Resulting graph

```
main      7144600  (v0.3.0)
            │
develop   …─────── merge(safety) ─ phase4(auth) ─ phase4(security) ─ phase4(tests) ─ phase4(docs)
            │
archive/   main-broken-2026-11-30 (tag), main-broken-archive,
           archive/phase4-clean-wip-2026-11-30, phase4-wip-safety-20261130-085534
```

`git log --oneline origin/main..develop` lists **only** `phase4(...)`/`merge(safety)`/
`chore(git)`/`fix(i18n)` commits — no Phase-1–3 history was rewritten.
