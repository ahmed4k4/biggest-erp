# Branch protection — required remote settings

`git` cannot set these; they are a one-time repository setting on GitHub. Apply
them once, immediately after this branch is pushed.

## Apply in one line

Using the GitHub CLI (requires `gh auth login`):

```bash
gh api -X PUT repos/:owner/:repo/branches/main/protection \
  -F required_pull_request_reviews.required_approving_review_count=0 \
  -F required_status_checks.strict=true \
  -F required_status_checks.contexts[]="ci" \
  -F enforce_admins=true \
  -F allow_force_pushes=false \
  -F allow_deletions=false && \
gh api -X PUT repos/:owner/:repo/branches/develop/protection \
  -F required_pull_request_reviews.required_approving_review_count=0 \
  -F required_status_checks.strict=true \
  -F required_status_checks.contexts[]="ci" \
  -F allow_force_pushes=false \
  -F allow_deletions=false
```

Or by hand: **Settings → Branches → Add branch protection rule**.

## `main`

| Setting                               | Value                    | Why                                            |
| ------------------------------------- | ------------------------ | ---------------------------------------------- |
| Require a pull request before merging | ✅                       | `main` must only receive a reviewed release    |
| → Require approvals                   | 1 (or 0 for a solo repo) | adjust to the team size                        |
| Require status checks to pass         | ✅ `ci`                  | a release that does not build is not a release |
| → Require branches to be up to date   | ✅                       | the merge commit is what actually ships        |
| Require conversation resolution       | ✅                       |                                                |
| Do not allow bypassing the above      | ✅                       | admins included — this is the whole point      |
| Allow force pushes                    | ❌                       | ADR-001                                        |
| Allow deletions                       | ❌                       |                                                |

## `develop`

| Setting                               | Value                                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Require a pull request before merging | ✅                                                                                                                     |
| Require status checks to pass (`ci`)  | ✅                                                                                                                     |
| Allow force pushes                    | ❌ (except the documented handoff amend in ADR-001's carve-out; if that is needed, do it before protection is enabled) |
| Allow deletions                       | ❌                                                                                                                     |

## Tags

| Setting                           | Value                      | Why                                     |
| --------------------------------- | -------------------------- | --------------------------------------- |
| Protect tags matching `v*`        | ✅                         | a release tag must never move           |
| Protect tags matching `archive/*` | ✅                         | these are the permanent forensic copies |
| Signed tags                       | recommended (`git tag -s`) | provenance for a release                |
| Immutable                         | ✅ no update, no delete    |                                         |
| Who may push tags                 | **maintainers only**       | an accidental tag push is a fake release |

## Merge strategy (enforces ADR-002)

| Setting on the repository (Settings → General → Pull requests) | Value |
|---|---|
| Allow merge commits | ❌ |
| **Allow squash merging** | **✅** (the only enabled strategy) |
| Allow rebase merging | ❌ |
| Automatically delete head branches | ✅ |

With only squash-merge enabled, a PR to `main` cannot drag `develop`'s superseded
commits onto the release branch — GitHub offers no other button. This is the
mechanical enforcement of ADR-002, not a convention someone has to remember.

## `archive/*` branches

Create these once and leave them: `archive/main-broken-2026-11-30`,
`archive/phase4-clean-wip-2026-11-30`, and the tag
`phase4-wip-safety-20261130-085534`. They are the evidence trail for how Phase 4
was rebuilt; deleting them destroys the audit.
