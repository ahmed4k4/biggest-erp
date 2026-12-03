# ADR-001 — Git flow

- **Status:** accepted
- **Date:** 2026-11-30
- **Supersedes:** the ad-hoc "commit to main, tag at phase end" habit from Phases 1–3.
- **See also:** ADR-002 for the release process (cut release branch, PR, squash-merge, tag, back-merge).

## Context

Phases 1–3 were built directly on `main`. Phase 4 was then started on `main` too,
and when that session died, `origin/main` was left holding two commits that **did
not build**: `9a59138` had BOM-corrupted 22 manifests (so `JSON.parse` threw in
build, `test:core` and `test:api`) and a `sync.ts` truncated mid-statement. The
only reliably good point in the whole history was the tag `phase3-done`.

Three things made the recovery expensive, and each is addressed here:

1. **`main` had no guarantee of being releasable.** Nothing marked the boundary
   between "last known good" and "work in progress" except a tag someone
   remembered to push.
2. **Work was batched.** One commit carried eight deliverables; after the crash
   there was no way to tell which of the eight were finished.
3. **The damaged state was the integration branch.** Recovering meant moving a
   shared branch, which is a force-push — acceptable only when the old tip is
   preserved somewhere permanent, so it had to be archived first.

Operating conditions that constrain the answer:

- Several parallel workspaces (admin, store, branch agent, api worker), some of
  which are **offline-first** and ship to shops on their own cadence.
- A single developer plus AI sessions, not a review team.
- No feature-flag infrastructure, and none planned before Phase 8.

## Decision

Adopt a **simplified git-flow**:

| Branch                  | Role                    | Rules                                                                                                                   |
| ----------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `main`                  | Released states only    | Every commit is tagged `vX.Y.Z`. No direct pushes. Enters only via a release PR from `develop`.                         |
| `develop`               | Integration             | All work lands here. PR required, CI green, no force-push.                                                              |
| `feature/<slug>`        | One deliverable         | Branched from `develop`, squash-merged back, deleted after merge.                                                       |
| `hotfix/<slug>`         | Urgent fix to a release | Branched from the `vX.Y.Z` tag on `main`, merged to **both** `main` and `develop`, then tagged `vX.Y.(Z+1)`.            |
| `archive/<what>-<date>` | Permanent forensic copy | Never merged, never deleted. A force-push is allowed **only** after the old tip exists under an `archive/` name or tag. |

A **phase** ends with: cut `release/phase-N` from `develop` → verify gates → PR to
`main` → tag `vX.Y.0` → merge the release commit back into `develop`.

### Commit granularity (the rule that actually saved this rebuild)

One deliverable per commit. A commit must leave the tree building. The message
format is `<phase>(<area>): <imperative> <object>`, e.g.
`phase4(sync): add pull, cursor and heartbeat endpoints`.

The handoff files under `handoff/` are updated **inside the same commit** as the
change they describe, so a commit can never claim a state the tree is not in.

## Alternatives rejected

**Trunk-based development.** The default choice for a modern monorepo, and it
removes long-lived branches entirely — but it assumes short-lived feature work
hidden behind **feature flags**. We have no flag infrastructure, and the branch
agent is deployed to shops that update on their own schedule, so an
unfinished-but-merged change is a real customer-visible risk. Revisit after
Phase 8, when flags exist.

**GitHub Flow (main + feature branches, deploy on merge to main).** Simple and
well supported, but it has **no hotfix path**: a fix for a device in a shop must
be cut from the _released_ commit, not from whatever `develop` happens to
contain. With offline branches in production, that distinction is the whole
point of a hotfix.

**Continuing as before (commit to main).** Rejected by evidence: it produced the
situation this ADR was written to prevent.

## Consequences

- Every session works on `develop`; `main` becomes boring, which is the goal.
- Recovering from a mistake is cheap: the last tag is always a known-good tree.
- A force-push is never the first tool — archive first, then rewrite.
- Slightly more ceremony per phase (a release branch, a PR, a tag).
- Contributors must not commit to `main` directly; protection enforces it (see
  `docs/GIT-PROTECTION.md`).
