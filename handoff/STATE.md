<!-- updated: 2026-11-30T09:05:00+02:00 -->

# STATE

| Field                   | Value                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------- |
| **phase**               | 4 — API worker (auth, RBAC, grants, sync, read endpoints)                          |
| **posture**             | PATH (a) REBUILD-CLEAN                                                             |
| **branch**              | `phase4-clean` (branched from tag `phase3-done` @ `7144600`)                       |
| **base verified**       | ✅ typecheck 10/10 · lint 10/10 · build 2/2 · test:core 150 · test:db 89           |
| **last completed item** | B — env validation, `withRole`/`withSystem` client, RFC7807 errors, logger, tokens |
| **next item**           | **BLOCKED** — PIN hashing decision (handoff/QUESTIONS.md Q1)                       |
| **blocked_by**          | PIN/crypto choice: `argon2id` cannot run on Workers (CPU budget + Node branch)     |
| **safe_to_resume_at**   | `services/api/src/auth/pin.ts`, after Q1 is answered                               |

## verified_commands (right now)

| Command          | Result                                             |
| ---------------- | -------------------------------------------------- |
| `pnpm typecheck` | 10/10 ✅                                           |
| `pnpm lint`      | 10/10 ✅                                           |
| `pnpm build`     | 2/2 ✅                                             |
| `pnpm test:core` | 150 passed ✅                                      |
| `pnpm test:db`   | 89/89 ✅                                           |
| `pnpm test:api`  | not built yet (blocked on Q1)                      |
| api typecheck    | `pnpm --filter @biggest/api typecheck` ✅ 0 errors |
| api lint         | `pnpm --filter @biggest/api lint` ✅ 0 warnings    |
| BOM hook         | implemented ✅ (verified by rejection)             |

## Safety net

- Wreckage preserved: branch+tag `phase4-wip-safety-20261130-085534` (commit
  `3bbbe78`), pushed to origin.
- DB backup: `dist/db-before-reset-20261129033714..sql` (877 KB).
- DB engine: docker container `biggest-db`, db `biggest`, port 54329.
