<!-- updated: 2026-11-30T09:05:00+02:00 -->

# STATE

| Field                   | Value                                                                    |
| ----------------------- | ------------------------------------------------------------------------ |
| **phase**               | 4 — API worker (auth, RBAC, grants, sync, read endpoints)                |
| **posture**             | PATH (a) REBUILD-CLEAN                                                   |
| **branch**              | `phase4-clean` (branched from tag `phase3-done` @ `7144600`)             |
| **base verified**       | ✅ typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 · test:db 89 |
| **last completed item** | R1 — BOM stripped from 22 text files, `.gitattributes`, pre-commit hook  |
| **next item**           | R2 — record decisions D-44…D-48                                          |
| **blocked_by**          | none                                                                     |
| **safe_to_resume_at**   | `services/api/src/routes/sync.ts` (R3)                                   |

## verified_commands (right now)

| Command          | Result                                 |
| ---------------- | -------------------------------------- |
| `pnpm typecheck` | 10/10 ✅                               |
| `pnpm lint`      | 10/10 ✅                               |
| `pnpm build`     | 2/2 ✅                                 |
| `pnpm test:core` | 150 passed ✅                          |
| `pnpm test:db`   | 89/89 ✅                               |
| `pnpm test:api`  | not built yet (R9)                     |
| BOM hook         | implemented ✅ (verified by rejection) |

## Safety net

- Wreckage preserved: branch+tag `phase4-wip-safety-20261130-085534` (commit
  `3bbbe78`), pushed to origin.
- DB backup: `dist/db-before-reset-20261129033714..sql` (877 KB).
- DB engine: docker container `biggest-db`, db `biggest`, port 54329.
