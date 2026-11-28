// scripts/seed-ci.mjs — `pnpm db:seed:ci`
//
// Runs the seed with SEED_CI=1 (5 models, 20 customers) without a shell-specific
// `set VAR=1 && …`, so the same script works in PowerShell, cmd and bash.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const result = spawnSync(
  "pnpm",
  ["-C", join("packages", "db"), "exec", "tsx", join("seed", "index.ts")],
  { stdio: "inherit", env: { ...process.env, SEED_CI: "1" }, shell: true },
);

process.exit(result.status ?? 1);
