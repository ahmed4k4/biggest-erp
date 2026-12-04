<!-- updated: 2026-12-04T10:45:00+02:00 -->

# GIT-LOG — `origin/main..develop` (newest first)

`main` = `0f52a5c` (= tag **`v0.6.0`**, the Phase-6 release — merged before this
session). `develop` = `7ba3de0` (**53** commits). `release/v0.7.0` points at the
same commit as `develop`.

```text
7ba3de0 phase7(store): E2E suite, branch-aware checkout, handoff refresh
4211efe phase7(api): per-transaction connections, storefront CORS, online-order numbering (0035)
c55099a phase7(store): connect the storefront to the API (B2-B5)
78fd835 phase7(api): storefront branches read + detail shape fix
0e3e230 phase7(storefront): public catalogue endpoints (0033) + invoice length fix (0034)
c0e9110 release: v0.7.0 - Phase 7 (Storefront)
a979b5f chore(release): sync develop with v0.6.0
82507b1 release: v0.6.0 PR body and QUESTIONS Q8
c86f6a8 phase6(docs): handoff refresh and Phase-7 resume point
0f52a5c <squash: Release/v0.6.0 on main — the v0.6.0 tag points here>
```

## Notes

- **The five Phase-7 commits above the release commit are the storefront.** They were
  developed on `develop` while `release/v0.7.0` sat at `c0e9110`, so the release
  branch was fast-forwarded to `develop` (`7ba3de0`) before the PR was refreshed —
  otherwise the PR would have shipped a half-built Phase 7.
- `7ba3de0` and `4211efe` are this session's work: the E2E suite, the checkout fixes,
  the handoff refresh (STATE, TESTS, DECISIONS D-74…D-77, QUESTIONS Q9, PR-v0.7.0),
  and the three defects the storefront exposed (D-75 per-transaction connections,
  the CORS allow-list, D-77 online-order numbering).
- The two commits of the dead Phase-4 session (`7ba3d61`, `9a59138`) are still in
  `develop` for forensic reference. ADR-002's squash-merge is what keeps them off
  `main`.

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
