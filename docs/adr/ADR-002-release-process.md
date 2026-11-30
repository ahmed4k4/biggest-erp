# ADR-002 — Release process

- **Status:** accepted
- **Date:** 2026-11-30
- **Relates to:** ADR-001 (git flow)

## Context

ADR-001 established the shape: `main` holds releases only, `develop` is the
integration branch. It did not say *how* a release travels from one to the other.

That gap matters here for two concrete reasons:

1. **`develop` carries history that must never reach `main`.** The Phase-4 rebuild
   merged the aborted session's commits (`7ba3d61`, `9a59138`) into `develop`
   deliberately, so the evidence survives (`handoff/GIT-SURGERY.md`). One of them
   does not build. A plain merge would drag it onto `main`.
2. **`develop` accumulates one commit per deliverable.** That granularity is what
   made the Phase-4 recovery cheap — but it is the wrong history for a release.
   Nobody reading `main` wants to know which of forty commits fixed a typo.

There is also a rhythm question: how often does a release happen?

## Decision

**The release procedure:**

1. Cut `release/vX.Y.Z` from `develop`.
2. On the release branch: bump every manifest version, write the `CHANGELOG.md`
   entry, run all gates locally.
3. Open a PR `release/vX.Y.Z` → `main`. CI must be green.
4. **Squash-merge** the PR. `main` gets exactly one commit per release.
5. Tag `main` after the merge: `git tag -a vX.Y.Z && git push origin vX.Y.Z`.
6. **Back-merge**: `git checkout develop && git merge origin/main --no-ff -m
   "chore(release): sync develop with vX.Y.Z"`, so `develop` is never "behind"
   and the next PR has an honest base.
7. Delete `release/vX.Y.Z`, locally and on the remote.
8. **Never** merge `develop` → `main` directly. **Never** push to `main` directly.

**The rhythm:** one release PR per sub-phase — not per commit, and not per every
small change. A sub-phase is a coherent chunk of work with all gates green and a
written STOP report.

Current cadence:

| Sub-phase | Version |
|---|---|
| Phase 4 — API worker | `v0.4.0` |
| Phase 5 Part 1 — sales + transfers | `v0.5.0` |
| Phase 5 Part 2 — cashbox, attendance corrections, online orders | `v0.5.1` |
| Phase 6 | `v0.6.0` |

## Why squash-merge specifically

A squash-merge is not a style preference here; it is the mechanism that keeps the
superseded commits off `main`. The alternatives:

- **Merge commit** — `main` inherits `develop`'s full history, including
  `9a59138`. Rejected: that commit does not build, and `main` must always be
  deployable.
- **Rebase merge** — rewrites forty commits into new hashes; a conflict means
  resolving the same thing repeatedly, and the result still carries the
  superseded work as individual commits. Rejected.
- **Fast-forward** — impossible once the two histories diverge, and would put
  every granular commit on `main`.

Squash also gives a useful property: the diff on `main` between two tags is exactly
"what changed in this release", which is what a reviewer or a rollback needs.

## Consequences

- `main` is one commit per release; the history reads as a list of releases.
- Tags are immutable markers of a deployable tree.
- `develop` keeps the granular (and partly superseded) history, which is the
  forensic record.
- A release PR is a natural checkpoint: if a session dies mid-phase, the previous
  release is still on `main` and deployable. That is the property the Phase-4
  rebuild needed and did not have.
- Cost: one extra branch and one PR per sub-phase, plus a back-merge. Roughly ten
  minutes per release.
