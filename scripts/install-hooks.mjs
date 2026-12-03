#!/usr/bin/env node
/**
 * scripts/install-hooks.mjs — install the repo's git hooks (D-46).
 *
 * Runs from `pnpm prepare`, so a fresh clone gets the guards automatically.
 * Hooks are plain Node scripts, not shell, so they behave the same on Windows.
 * A hook is skipped (with a notice) when `.git` is absent, e.g. in a tarball.
 */
import { copyFileSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const hooksDir = join(root, ".git", "hooks");

if (!existsSync(join(root, ".git"))) {
  console.log("install-hooks: no .git directory, skipping");
  process.exit(0);
}

mkdirSync(hooksDir, { recursive: true });
const target = join(hooksDir, "pre-commit");
copyFileSync(join(here, "check-bom.mjs"), target);
chmodSync(target, 0o755);
console.log("install-hooks: pre-commit installed (.git/hooks/pre-commit)");
