<!-- updated: 2026-11-30T09:05:00+02:00 -->

# TESTS — last run of every gate

Refreshed inside the same commit as any change that affects test outcomes.

## Base verification (phase3-done → phase4-clean)

| Gate      | Command          | Result                     | Timestamp              |
| --------- | ---------------- | -------------------------- | ---------------------- |
| typecheck | `pnpm typecheck` | ✅ 10/10, 0 errors         | 2026-11-30T08:58+02:00 |
| lint      | `pnpm lint`      | ✅ 10/10, 0 warnings       | 2026-11-30T08:59+02:00 |
| build     | `pnpm build`     | ✅ 2/2                     | 2026-11-30T09:00+02:00 |
| test:core | `pnpm test:core` | ✅ 150 passed / 7 files    | 2026-11-30T09:01+02:00 |
| test:db   | `pnpm test:db`   | ✅ 89 assertions, 0 failed | 2026-11-30T09:02+02:00 |

## After R1 (BOM strip)

| Gate                         | Result                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| `node scripts/check-bom.mjs` | ✅ clean (22 files stripped)                                                                  |
| pre-commit hook              | ✅ **rejected** a deliberately BOM'd `test-bom-probe.json` (commit aborted, nothing recorded) |
| BOM-only proof               | `git diff --cached --numstat` → `1 1` on every stripped file                                  |

## Phase 4 (R3+)

_Not yet built._ `pnpm test:api` does not exist on this branch until R9.
