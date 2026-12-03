// bump-version.mjs — set the version in every workspace manifest.
//
// Rewrites only the "version" line, preserving the rest of the file byte for
// byte. Deliberately not a JSON parse/stringify round trip: that is exactly the
// operation that BOM'd and re-encoded 22 files in the previous session (D-46).
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!version) {
  console.error("usage: node scripts/bump-version.mjs <x.y.z>");
  process.exit(2);
}

const MANIFESTS = [
  "package.json",
  "apps/admin/package.json",
  "apps/store/package.json",
  "packages/api-client/package.json",
  "packages/config/package.json",
  "packages/core/package.json",
  "packages/db/package.json",
  "packages/i18n/package.json",
  "packages/sync/package.json",
  "packages/ui/package.json",
  "services/api/package.json",
];

let changed = 0;
for (const file of MANIFESTS) {
  const text = readFileSync(file, "utf8");
  // Match the first "version": "..." at object level (4 spaces or 2).
  const updated = text.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${version}"`);
  if (updated === text) {
    console.log(`${file}: no version field changed`);
    continue;
  }
  if (updated.charCodeAt(0) === 0xfeff) throw new Error(`${file}: refusing to write a BOM`);
  writeFileSync(file, updated);
  changed += 1;
  console.log(`${file} -> ${version}`);
}
console.log(`\n${changed} manifest(s) bumped`);
