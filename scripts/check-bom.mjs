#!/usr/bin/env node
/**
 * scripts/check-bom.mjs — pre-commit guard (D-46).
 *
 * Rejects any staged text file whose first three bytes are EF BB BF (a UTF-8
 * BOM). Installed by `pnpm prepare` into `.git/hooks/pre-commit`.
 *
 * Why a hook and not only .gitattributes: `.gitattributes` normalises line
 * endings, it cannot remove a BOM. And a BOM in `package.json` is not a style
 * issue — it makes `JSON.parse` throw, which took down `pnpm build`,
 * `pnpm test:core` and `pnpm test:api` simultaneously (see handoff/FORENSIC.md).
 *
 * Escape hatch for a deliberate exception: `git commit --no-verify`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEXT = /\.(json|ts|tsx|mjs|cjs|js|jsx|md|ya?ml|sql|toml|css)$/i;
const EXCLUDED = new Set(["packages/db/drizzle/meta/_journal.json"]);

const staged = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
  encoding: "utf8",
})
  .split(/\r?\n/)
  .filter(Boolean);

const offenders = [];
for (const file of staged) {
  if (!TEXT.test(file) || EXCLUDED.has(file)) continue;
  let buf;
  try {
    buf = readFileSync(file);
  } catch {
    continue; // deleted in the index
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    offenders.push(file);
}

if (offenders.length > 0) {
  console.error("\ncommit rejected — these staged files start with a UTF-8 BOM (EF BB BF):\n");
  for (const f of offenders) console.error(`  ${f}`);
  console.error("\nFix with:  node scripts/strip-bom.mjs   (then re-stage)");
  console.error("Why: a BOM makes JSON.parse throw and breaks build/tests (D-46).\n");
  process.exit(1);
}
