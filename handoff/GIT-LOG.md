<!-- updated: 2026-11-30T18:50:00+02:00 -->

# GIT-LOG — `origin/main..develop` (newest first)

`main` = `7144600` (= tag `v0.3.0`, the Phase-3 release).

```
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

- The history above includes the two commits of the dead session
  (`7ba3d61`, `9a59138`) because §0.4 merged the safety branch into `develop` for
  forensic reference. They are **superseded**: `sync.ts` was rewritten, the frozen
  SQL restored, and the unreviewed migrations `0014`–`0021` dropped.
- Everything after `merge(safety)` is this session, one deliverable per commit.

## Reference — preserved, not released

```
phase4-wip-safety-20261130-085534   (branch + tag)  dead-session state
archive/main-broken-2026-11-30      (tag)           the broken main
main-broken-archive                 (branch)        same, as a branch
archive/phase4-clean-wip-2026-11-30 (branch)        first rebuild attempt
```
