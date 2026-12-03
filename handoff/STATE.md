<!-- updated: 2026-11-30T20:05:00+02:00 -->

# STATE

> **release/v0.4.0 PR open — awaiting CI green then squash-merge. Do not delete
> the release branch until the `v0.4.0` tag is pushed.**
> PR: https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.4.0
> Body to paste: `handoff/PR-v0.4.0.md`

| Field                   | Value                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------- |
| **phase**               | 5 Part 1 — sales + transfers (in progress after the v0.4.0 release)                    |
| **branch**              | `release/v0.4.0` → `main`; then work returns to `develop`                             |
| **last completed item** | A — v0.4.0 release branch cut, versions bumped, CHANGELOG written, PR body ready       |
| **next item**           | Part B (CI), Part C (ADR-002), Part D (sales + transfers)                              |
| **blocked_by**          | v0.4.0 merge needs a human with repo access (`gh` is not installed here)               |
| **safe_to_resume_at**   | `.github/workflows/ci.yml` (Part B)                                                   |
| **tag**                 | `phase4-done`                                                                         |

## verified_commands (right now — all green)

| Command          | Result                                                   |
| ---------------- | -------------------------------------------------------- |
| `pnpm typecheck` | 10/10, 0 errors ✅                                       |
| `pnpm lint`      | 10/10, 0 warnings ✅                                     |
| `pnpm build`     | 2/2 ✅                                                   |
| `pnpm test:core` | 150 passed ✅                                            |
| `pnpm test:db`   | 97/97 (89 + 8 `api_rls`) ✅                              |
| `pnpm test:api`  | 256 passed, 17 files, 91.64% lines / 80.29% branches ✅  |
| `pnpm api:dev`   | boots clean; `GET /health` → 200 ✅                      |
| BOM hook         | installed and verified by an actually-rejected commit ✅ |

## Safety net

- `main` rebuilt from `phase3-done`; broken history preserved at
  `archive/main-broken-2026-11-30` (tag) and `main-broken-archive` (branch).
- Dead-session work preserved at `phase4-wip-safety-20261130-085534` (branch + tag).
- Old integration branch preserved at `archive/phase4-clean-wip-2026-11-30`.
- DB backup: `dist/db-before-reset-20261129033714..sql`.
- DB engine: docker `biggest-db`, db `biggest`, port 54329.

## Open questions

None. `handoff/QUESTIONS.md` records the resolved Q1 (auth hashing, → D-47).
