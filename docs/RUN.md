# RUN.md

Everything you need to install, run, build and package BIGGEST. No cloud account
is required for this phase — the whole stack runs offline on your machine.

---

## 1. Prerequisites

| Tool               | Version                        | Notes                                                                |
| ------------------ | ------------------------------ | -------------------------------------------------------------------- |
| **Node.js**        | `>= 20.9` (22 LTS recommended) | `next@15` requires 18.18+, but 20.9+ is what this repo is tested on. |
| **pnpm**           | `>= 9` (10.20 used here)       | Enable with `corepack enable` if it is not installed.                |
| **Git**            | any recent                     | For clone and packaging.                                             |
| **Chrome or Edge** | any recent                     | Only for the optional visual QA / Lighthouse scripts.                |

Check them:

```bash
node --version      # v20.9.0 or newer
pnpm --version      # 9.x or newer
```

If `pnpm` is missing:

```bash
corepack enable
corepack prepare pnpm@10.20.0 --activate
```

> **Windows note.** All commands below work in PowerShell 5.1+. There is no
> `&&` chaining in 5.1 — use `;` or run the commands one per line.

---

## 2. Install

```bash
pnpm install
```

This installs every workspace package and links `@biggest/*` by name. Expect
roughly 400 packages; the first install takes a couple of minutes.

**Fully offline installs** are possible once the store is warm:

```bash
pnpm install --offline
```

---

## 3. Develop

```bash
pnpm dev:store        # storefront  → http://localhost:3000
pnpm dev:admin        # console     → http://localhost:3001
pnpm dev              # both, via Turborepo
```

There is no API server yet, so nothing is requested from the network at
runtime — the store and the console run entirely on local mock data.

### Pages worth opening first

| URL                             | What it is                                       |
| ------------------------------- | ------------------------------------------------ |
| `http://localhost:3000/`        | Storefront home                                  |
| `http://localhost:3000/design/` | **Design-system showcase** — the visual contract |
| `http://localhost:3001/`        | Operations dashboard (RTL shell)                 |
| `http://localhost:3001/login/`  | Login placeholder (no auth, by design)           |

### Switching language and theme

Both apps render Arabic/RTL/light by default. The header controls switch to
English/LTR and to dark; the choice is persisted in `localStorage` and applied
before first paint (no flash).

---

## 4. Quality gates

Run these before every commit. All four must be green.

```bash
pnpm typecheck        # tsc --noEmit across 10 packages
pnpm lint             # ESLint 9 flat config across 10 packages
pnpm build            # static export of store + admin
pnpm format:check     # Prettier
```

Expected output: Turborepo reports `Tasks: 10 successful, 10 total` for
typecheck and lint, and 2 successful for build.

---

## 5. Build (production static export)

```bash
pnpm build
```

Both apps use `output: 'export'`, so the build produces **plain static files** —
no Node server, no server actions, no middleware:

```
apps/store/out/      ← deploy this to any CDN / S3 bucket / nginx
apps/admin/out/
```

Preview the built output locally:

```bash
pnpm --filter @biggest/store start     # serves out/ on :3000
pnpm --filter @biggest/admin start     # serves out/ on :3001
```

`NEXT_PUBLIC_API_URL` is the only environment variable a deployment needs once
the API exists; it is not used in this phase.

---

## 6. Package the source

Produces a zip of the repository for hand-off, excluding `node_modules`, `.next`,
`out`, `dist`, `.turbo` and `.git`.

```bash
# Windows
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1

# macOS / Linux / Git Bash / WSL
bash scripts/package.sh
```

Output: `dist/biggest-erp-src-YYYYMMDD.zip`. The script prints the absolute path
and the size, and fails loudly if the zip was not created.

---

## 7. Visual QA tooling (optional)

These scripts drive the Chrome/Edge already installed on the machine. They are
development tools only — nothing here ships to users.

```bash
node scripts/shot.mjs http://localhost:3000/ docs/screenshots/home.png --w=1440 --h=900 --full
node scripts/audit.mjs http://localhost:3000/ 1440      # overflow, 44px targets, AA contrast
node scripts/audit.mjs http://localhost:3000/ 360
node scripts/spill.mjs http://localhost:3000/ 360       # which element overflows, and why
node scripts/bisect.mjs http://localhost:3000/ 360      # which section causes it
node scripts/shot-el.mjs http://localhost:3000/ "#new-arrivals" out.png
```

Lighthouse (mobile, all four categories):

```bash
npx lighthouse@12 http://localhost:3000/ \
  --chrome-flags="--headless=new --no-sandbox" \
  --only-categories=performance,accessibility,best-practices,seo \
  --output=json --output-path=./.lighthouse-store.json --quiet
```

Current result: **Performance 93 · Accessibility 100 · Best Practices 100 · SEO 100**.

---

## 8. Troubleshooting

| Symptom                                            | Cause                                            | Fix                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `pnpm install` fails to resolve `@biggest/*`       | Workspace not linked                             | Run from the repo root, and confirm `pnpm-workspace.yaml` lists `apps/*`, `packages/*`, `services/*`.               |
| `ERR_PNPM_OUTDATED_LOCKFILE`                       | Lockfile from a different revision               | `pnpm install --no-frozen-lockfile`                                                                                 |
| Tailwind classes missing in a page                 | Class lives outside the scanned sources          | The preset already scans `packages/ui/src`; add another `@source` line in `packages/config/src/tailwind/index.css`. |
| Fonts fail to download at build                    | `next/font` fetches at build time                | The build needs network access to `fonts.googleapis.com` once; it is cached in `.next/cache` afterwards.            |
| `next build` reports a BOM error on `package.json` | File saved as UTF-8 with BOM by a Windows editor | Re-save as UTF-8 **without** BOM.                                                                                   |
| Arabic letters disconnected                        | `letter-spacing` / `uppercase` on Arabic         | Already neutralised in the preset for `[dir="rtl"]`; do not re-add it inline.                                       |
| Port already in use                                | Previous dev server still running                | `pnpm dev:store -- --port 3010` or stop the other process.                                                          |

---

## 9. What is intentionally missing

No auth, no API, no database, no cart, no checkout. See
[PROGRESS.md](PROGRESS.md) for the next-step recommendation and
[DECISIONS.md](DECISIONS.md) for the reasoning behind each boundary.
