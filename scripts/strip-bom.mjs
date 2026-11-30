#!/usr/bin/env node
/**
 * scripts/strip-bom.mjs — remove a leading UTF-8 BOM (EF BB BF) from text files.
 *
 * Why this exists (D-46): a `PowerShell` round-trip through `ConvertTo-Json` /
 * `Out-File` writes a BOM and re-encodes every quote. Node, Next's webpack
 * resolver and vitest's package-scope reader all parse `package.json` with
 * `JSON.parse`, which rejects a leading U+FEFF — so one BOM'd manifest breaks
 * `pnpm build` and every test runner at once. The damage is invisible in an
 * editor, which is exactly why it survived a whole session.
 *
 * Usage:
 *   node scripts/strip-bom.mjs            # fix in place, print what changed
 *   node scripts/strip-bom.mjs --check    # exit 1 if any BOM exists (CI / hook)
 *
 * Only the 3-byte prefix is removed. Line endings and the rest of the bytes are
 * left untouched, so a stripped file is byte-identical to the original minus the
 * BOM. `packages/db/drizzle/meta/_journal.json` is deliberately excluded: it is
 * the Drizzle journal, its content is never re-read as JSON by our tooling, and
 * rewriting a migration artefact buys nothing (D-47).
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const ROOT = process.cwd();
const TARGET_EXT = new Set([
  ".json",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  ".js",
  ".md",
  ".yml",
  ".yaml",
  ".sql",
]);
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  ".turbo",
  "out",
  "coverage",
  ".wrangler",
]);
const EXCLUDED = new Set(["packages/db/drizzle/meta/_journal.json"]);

const checkOnly = process.argv.includes("--check");
const BOM = [0xef, 0xbb, 0xbf];

/** @param {string} dir @param {string[]} hits */
function walk(dir, hits) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, hits);
      continue;
    }
    if (!TARGET_EXT.has(extname(name))) continue;
    const rel = relative(ROOT, full).replaceAll("\\", "/");
    if (EXCLUDED.has(rel)) continue;
    const buf = readFileSync(full);
    if (buf.length >= 3 && buf[0] === BOM[0] && buf[1] === BOM[1] && buf[2] === BOM[2])
      hits.push({ full, rel, buf });
  }
}

const hits = [];
walk(ROOT, hits);

if (checkOnly) {
  for (const { rel } of hits) console.error(`BOM: ${rel}`);
  console.error(
    hits.length === 0
      ? "strip-bom: clean"
      : `strip-bom: ${hits.length} file(s) start with EF BB BF`,
  );
  process.exit(hits.length === 0 ? 0 : 1);
}

for (const { full, rel, buf } of hits) {
  writeFileSync(full, buf.subarray(3));
  console.log(`stripped: ${rel}`);
}
console.log(`strip-bom: ${hits.length} file(s) fixed`);
