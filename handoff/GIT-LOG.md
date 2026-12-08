<!-- updated: 2026-12-08T00:00:00+02:00 -->

# GIT-LOG — `origin/main..develop` (newest first)

`main` = `f4b81a5` (= tag **`v0.10.0`**, the Phase-10 release, squash-merged).
`develop` = the tip of this list (**78** commits ahead). `release/v1.0.0` = `bf5add0`,
open as **Q13**.

```text
<handoff> docs(handoff): v1.0.0 release notes, PR body, D-88/D-89, Q13, refreshed state
<deps>    chore(deps): 0 critical and 0 high in the production tree
<docs>    docs: README, deployment guide and the Arabic user manual
<e2e>     test(e2e): one script that drives every product, and the two fixes it found
<sync>    fix(sync): a new product now reaches a till, and a sale can now be pushed
<release> chore(release): v1.0.0 — versions, changelog, PR notes and Q13
24de532 docs(handoff): refresh STATE, GIT-LOG, TESTS, DECISIONS (D-85..D-87), reviewer notes
00168ee chore: bring the v0.10.0 version bump back to develop
a5b519e chore(release): v0.10.0 — versions, changelog, PR notes and Q12
81fc5da fix(db): role claims, pickup enum, seed uniqueness and shipped-cancel ledger
89b934f feat(branch-agent): hardware diagnostics and the ETA stub
993c68d feat(server-agent): backups, weekly Excel archive and local dashboard
5cbcfd8 fix(ci): use local fonts via @fontsource to avoid network fetch
04f60c2 chore(release): sync develop with v0.9.0
b218431 phase8(docs): handoff, and the recorded hash
b881bce phase8(docs): handoff refresh for the Branch Agent (STATE, TESTS, DECISIONS D-78..D-81)
bb8a792 phase8(branch-agent): offline Electron till with a local SQLite and a sync engine
167cfc5 chore(release): sync develop with v0.7.0
10d8980 phase7(docs): GIT-LOG and reviewer handoff for the Phase-7 release
7ba3de0 phase7(store): E2E suite, branch-aware checkout, handoff refresh
c0e9110 release: v0.7.0 - Phase 7 (Storefront)
```

## Notes

- **`4b22989` is Phase 9.** The admin console on four new report functions (`0036`),
  plus the CI fix that unblocked the Phase-8 PR. One additive migration; no existing
  table, route or service was changed.
- The Phase-8 commits above `167cfc5` were squashed onto `main` as `ededda4` and the
  tag `v0.8.0` points there.
- `v0.9.0` is **not** tagged: a tag must point at a commit on `main`, and the PR is
  awaiting a human squash-merge (QUESTIONS Q11).
a979b5f chore(release): sync develop with v0.6.0
82507b1 release: v0.6.0 PR body and QUESTIONS Q8
c86f6a8 phase6(docs): handoff refresh and Phase-7 resume point
0f52a5c <squash: Release/v0.6.0 on main — the v0.6.0 tag points here>
```

## Notes

- **`bb8a792` is Phase 8.** `apps/branch-agent` (Electron + SQLite), the sync engine,
  the local API and the POS, plus the three fixes found while building them. It is
  **client-side only**: no server migration, route or service changed.
- The Phase-7 commits above `c0e9110` were squashed onto `main` as `3cfe597` and the
  tag `v0.7.0` points there; `develop` was back-merged as `167cfc5`.
- `v0.8.0` is **not** tagged: a tag must point at a commit on `main`, and the PR is
  awaiting a human squash-merge (QUESTIONS Q10).
- The two commits of the dead Phase-4 session (`7ba3d61`, `9a59138`) are still in
  `develop` for forensic reference. ADR-002's squash-merge keeps them off `main`.

## Reference — preserved, not released

```text
phase4-wip-safety-20261130-085534   (branch + tag)  dead-session state
archive/main-broken-2026-11-30      (tag)           the broken main
main-broken-archive                 (branch)        same, as a branch
archive/phase4-clean-wip-2026-11-30 (branch)        first rebuild attempt
```

`origin/phase4-clean` was deleted on 2026-12-01 — it pointed at the _same commit_
(`e264254`) as `archive/phase4-clean-wip-2026-11-30`, so no history was lost. See
`handoff/BRANCH-CLEANUP.md`.
