<!-- updated: 2026-12-03T15:55:00+02:00 -->

# GIT-LOG — `origin/main..develop` (newest first)

`main` = `0c705b7` (= tag **`v0.4.0`**, the Phase-4 release — merged this session).
`develop` = `697cfa7` (**42** commits). The back-merge `4190e91` is in this list;
it changed no file, only joined the histories.

```text
697cfa7 phase6: returns, cashbox report, store pickup, and the withSystem debt
4190e91 chore(release): sync develop with v0.4.0
91ddb03 phase5(docs): Phase 5 Part 2 handoff, D-66..D-68, and test isolation
b25a80f phase5(attendance): correct a punch through fn_correct_attendance (0023)
04f8662 phase5(cashbox): close a till through fn_close_cashbox (0022)
e492a93 phase5(docs): renumber Phase-5 decisions to D-60..D-65 (global uniqueness)
b60a235 phase5(docs): re-issue Q6 reminder (PR unmerged)
8f58845 phase5(docs): add the RESUME_POINT block and reconcile the log hashes
57f7041  phase5(docs): record D-54..D-59 for the orchestrator path and the test findings
625bee7  phase5(tests): per-IP login limit cases (4) — 313 API tests
7c686ce phase5(tests): drop the unused fixture variable (lint 10/10)
4c3e6f6 phase5(security): SECURITY DEFINER orchestrators (0016) + 14 api_rls assertions + 44 sales/transfers tests
c143493 chore(git): prune merged/abandoned branches (fail-closed)
1821513 phase5(docs): refresh STATE with the Q2 blocker and verified gate results
f219e41 phase5(docs): document the inventory-ledger blocker (Q2) with verified evidence
6d867c6 phase5(security): per-IP login limit with KV-aware reset; sync rejects malformed sales
6a874dc phase5(sales): service layer, routes, sync wiring, 0015 settings (D-56/D-57)
eaca1a4 chore(docs): ADR-002 release process (squash-merge rhythm)
a2e2dad chore(ci): GitHub Actions gates + smoke + security
701c187 phase4(release): open v0.4.0 PR
7d10970 release: v0.4.0 — Phase 4 (API worker)
3cc6dd8 phase4(docs): add API.md, PROGRESS phase-4 section, handoff refresh, zip excludes
a07dbea phase4(tests): add api_rls.sql (8 blocks) and 4 RLS-through-API HTTP tests
bd3fc59 phase4(security): reduce withSystem to 3 audited pre-tenant sites (D-49)
7487380 phase4(tests): 252 API tests, 91.58% lines / 80.26% branches; fix catalog route namespace
c9ee0d0 fix(i18n): repair cp1252-double-encoded characters in en dictionary and inventory comments
05239ca phase4(auth): route login through pin.ts and rehash legacy bcrypt on success
ebc2d46 phase4(auth): PBKDF2-SHA256 100k via WebCrypto + bcrypt fallback + rehash-on-login (D-47)
4072a70 phase4(sync): add 0014 device sync policies, fix sync.ts, RBAC reads roles from DB
73ea706 chore(git): adopt simplified git-flow + document branch protection
d640403 merge(safety): preserve dead-session work for forensic reference (not for release)
e264254 phase4(docs): mark state blocked on PIN-hash decision, record Q1
837644e phase4(B): env validation, withRole/withSystem db client, RFC7807 errors, logger, tokens, worker globals
97ef51d phase4(docs): record D-44 (no 0012), D-45 (tests colocated), D-46 (BOM hook)
9198cf2 phase4(docs): create handoff folder - STATE, FORENSIC, RECOVERY, DECISIONS, TESTS, GIT-LOG, INVENTORY
671ac3e phase4(chore): strip BOM from 22 text files, add .gitattributes and BOM hook
3bbbe78 phase4-wip: preserve dead-session state (audited, not to be merged)
9a59138 phase4(C/D/F/G/H/I/J/K): auth, grants, devices, sync, read endpoints, settings, middleware stack
7ba3d61 phase4(A/B/E/L): worker bootstrap, withRole db client, RBAC matrix, migration 0013 (refresh_tokens + change_log population)
ac6fedf phase3: final RESUME_POINT refresh
```

## Notes

- The two commits of the dead session (`7ba3d61`, `9a59138`) are in `develop` for
  forensic reference (§0.4 of the Phase-4 brief). They are **superseded**:
  `sync.ts` was rewritten, the frozen SQL restored, and the unreviewed migrations
  `0014`–`0021` dropped. ADR-002's squash-merge is what keeps them off `main`.
- The ten entries from `8f58845` up belong to prompt #8 (Phase 6): returns, the
  cashbox report, store pickup, the four pre-tenant lookups that removed the
  `withSystem` sites, and the sync batch-isolation fix (D-72).
- The eight entries from `4c3e6f6` up belong to prompt #6 (Phase 5 Part 1).
- The six entries from `8f58845` up belong to prompt #7 (Phase 5 Part 2): cashbox
  close, attendance corrections, online orders, the storefront token, **and 0026 —
  a security fix to `change_log_select`** found while writing the RLS assertions.
- **`release/v0.4.0` = `701c187`** — unmerged. `v0.4.0` is **not** tagged: a tag is
  created only after the PR is confirmed merged (QUESTIONS Q6).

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
