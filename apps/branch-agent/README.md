# apps/branch-agent — placeholder

**Status: not implemented in this phase.** This folder exists to reserve the
package boundary and record the decisions that will shape it. It contains no
buildable code and is not part of `pnpm build`.

## What it will be

An **Electron** desktop application that runs inside each BIGGEST branch on a
till / back-office PC. It is the _offline source of truth_ for that branch:

- **Electron** (main + preload + renderer) with `contextIsolation: true` and
  `nodeIntegration: false`. The renderer is React + TypeScript, built with the
  same Vite/Tailwind v4 pipeline as the web apps.
- **better-sqlite3** as the local database — synchronous, embedded, no server,
  survives a dead internet connection and a power cut.
- **Drizzle ORM** for typed queries and migrations against that SQLite file.
- Reuses `@biggest/ui`, `@biggest/i18n` and `@biggest/core` unchanged, so a
  cashier sees the same components and the same Arabic as the storefront.

## Why it matters for the architecture

The API Worker is _not_ on the checkout path. A sale must complete with the
network down:

```
cashier action ──► branch SQLite (commit) ──► sync_outbox ──► API Worker
                          │                                        │
                          └────────── receipt printed ◄────────────┘
```

`@biggest/sync` already declares this protocol (outbox rows, `mutationId`
idempotency, cursor-based pulls). `@biggest/db` declares the table conventions.

## Planned package.json (for the next phase)

```jsonc
{
  "name": "@biggest/branch-agent",
  "main": "dist/main/index.js",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "package": "electron-builder --win nsis",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "lint": "eslint . --max-warnings=0",
  },
  "dependencies": {
    "better-sqlite3": "^12",
    "drizzle-orm": "^0.44",
    "electron-updater": "^6",
  },
  "devDependencies": {
    "electron": "^38",
    "electron-builder": "^26",
    "electron-vite": "^4",
  },
}
```

## Open questions for the data phase

1. **Printer integration** — receipt printer is ESC/POS over USB; needs a
   native module or a small local bridge. Not decided.
2. **Cash drawer** — usually driven from the printer's RJ11 port; same bridge.
3. **Migration strategy** — Drizzle migrations must run on app start without
   blocking the first sale; needs a safe "migrate in a transaction, keep a
   backup copy" rule.
4. **Branch identity** — a branch code is provisioned once and stored in the
   SQLite file; the app must refuse to sync if it is missing.
