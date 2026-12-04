<!-- updated: 2026-12-04T18:30:00+02:00 -->

# STATE

> **Phase 8 (Branch Agent) is complete on `develop`.** The till now exists: an
> Electron app with a local SQLite that sells with no internet and syncs itself when
> the line returns. Q9 was merged, so `v0.7.0` is tagged on `main`, `develop` was
> back-merged and `release/v0.8.0` is cut and pushed with an open PR (**Q10**).

| Field                   | Value                                                                     |
| ----------------------- | ------------------------------------------------------------------------- |
| **phase**               | 8 — branch agent: **COMPLETE**                                            |
| **branch**              | `develop` = `bb8a792` (+ handoff commit)                                  |
| **main**                | `3cfe597` = tag **`v0.7.0`** (Phase 7 release, squash-merged)             |
| **release/v0.8.0**      | cut from `develop`, versions bumped to `0.8.0`, pushed; PR open (**Q10**) |
| **last completed item** | E — handoff refresh + zips                                                |
| **next item**           | Prompt #12 — Phase 9 (Admin Dashboard)                                    |
| **blocked_by**          | nothing on the code path; the `v0.8.0` merge is a human click             |
| **safe_to_resume_at**   | `apps/admin/`; migrations unchanged at `0035` (this phase is client-side) |

## verified_commands (right now)

| Command                                    | Result                                      |
| ------------------------------------------ | ------------------------------------------- |
| `pnpm typecheck`                           | **11/11**, 0 errors ✅                      |
| `pnpm lint`                                | **11/11**, 0 warnings ✅                    |
| `pnpm build`                               | **3/3** — admin, store, **branch-agent** ✅ |
| `pnpm test:core`                           | 150 passed ✅                               |
| `pnpm test:db`                             | 118/118 ✅                                  |
| `pnpm test:api`                            | 420 passed, 29 files ✅                     |
| `pnpm --filter @biggest/branch-agent test` | **40 passed, 6 files** ✅                   |
| `pnpm --filter @biggest/store test:e2e`    | 6 passed, 1 skipped ✅                      |

## What Phase 8 delivered

| Piece          | Where                                 | What it does                                                         |
| -------------- | ------------------------------------- | -------------------------------------------------------------------- |
| Electron shell | `apps/branch-agent/src/main/index.ts` | SQLite → local server → window; sandboxed renderer, no Node          |
| Local schema   | `src/db/schema.ts` + `migrate.ts`     | 15 tables mirroring Postgres; versioned by `user_version`            |
| Local reads    | `src/db/queries.ts`                   | Catalogue, search, exact barcode/SKU scan, stock from the ledger     |
| Offline sale   | `src/main/sales.ts`                   | One transaction: header + lines + ledger + outbox; invoice numbering |
| Offline login  | `src/main/pin.ts`                     | PBKDF2 verification of the server's hash format                      |
| Printing       | `src/main/printer.ts`                 | ESC/POS receipt as a byte buffer, invoice QR, Test Print             |
| Sync push/pull | `src/sync/engine.ts`                  | Per-entry verdicts; change-log pages applied before the cursor moves |
| Sync loop      | `src/sync/loop.ts`                    | Every 30 s, non-blocking, status for the UI                          |
| Local API      | `src/main/server.ts`                  | Hono on **127.0.0.1:4000**, serves the UI + `/api/*`                 |
| POS            | `src/renderer/`                       | Login, scanner-driven cart, cash/card, sale-complete screen          |

## Verified end to end (browser run against the real server)

Signed in offline with the seeded PIN → 12 products rendered → scanned `0001-01-M`
→ cart line added → paid by cash → **`ALX-TILL-1-000001`**, total `£450.00` → screen
checked visually. The only console noise was the deliberate 503 from the
unconfigured printer (printing must never block a sale).

## Fixed this session (each with the proof)

| Symptom (before)                                    | Cause                                                     | Now                                         |
| --------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| a scanned code added nothing to the cart            | the scanner hook kept its own copy of the input state     | the code is read from the event itself      |
| `?` — the production window would load a blank page | the local server never served the built renderer          | static serving added; `/` returns the shell |
| `esbuild`/Vite not resolvable in the package        | pnpm's strict node_modules; `plugin-react@6` needs Vite 8 | declared + versions aligned                 |

## Safety net

- `main` = `3cfe597` = **`v0.7.0`**; `v0.6.0` and earlier tags intact.
- Broken history at `archive/main-broken-2026-11-30`; dead session at
  `phase4-wip-safety-20261130-085534` (+ tag) — untouched.
- **No server migration this phase.** `0035` is still the last migration; Phase 8 is
  entirely client-side, so the API, the DB and the store are unchanged.
- No Phase-2…7 table, route or service was modified.

## Open questions

Q2, Q6, Q7, Q8, Q9 are resolved. **Q10 is the only open action**: merge
`release/v0.8.0`. Q3 (branch protection) remains non-blocking.

---

## RESUME_POINT

```
RESUME_POINT 2026-12-04 · biggest-erp

branch            develop @ bb8a792 (+ handoff commit), clean
main              3cfe597             (= tag v0.7.0, Phase 7 release, merged)
release/v0.8.0    cut, 0.8.0 bumped, pushed  (PR open — Q10, a HUMAN action)
tag v0.8.0        NOT created          (correct: main has not moved to Phase 8)
phase             8 COMPLETE           (branch-agent: Electron + SQLite + sync + POS)
next              prompt #12 — Phase 9 (Admin Dashboard). apps/admin/, no migration
                  needed unless the dashboard needs a new read; keep D-78…D-80.

gates             typecheck 11/11 · lint 11/11 · build 3/3 · test:core 150
                  test:db 118/118 · test:api 420 · branch-agent 40 · store E2E 6+1skip

BLOCKED_ON_HUMAN
  Q10: open https://github.com/ahmed4k4/biggest-erp/compare/main...release/v0.8.0
       → CI green → Squash and merge → reply "PR merged".
       Then: tag v0.8.0 → back-merge main into develop → delete release/v0.8.0.

DO_NOT_TOUCH
  archive/*, phase4-wip-safety-20261130-085534, main-broken-archive,
  docs/SPEC.md, brand/logo.webp, packages/core/src/code-template/**,
  migrations 0000-0011 and the seed (byte-identical to phase3-done),
  apps/store/next.config.ts `output: "export"` (D-76),
  apps/branch-agent/src/db/migrate.ts PRAGMA user_version (add a block, never edit
  an applied one — an installed till already has the old file on disk).
```
