// find-corruption.mjs — locate UTF-8 text that has been double-encoded
// ("â€"" / "Ã¢â€"" artefacts). Reports file and line. Diagnostic only.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const ROOT = process.cwd();
const EXT = new Set([".ts", ".tsx", ".sql", ".md", ".json", ".mjs", ".ps1"]);
const SKIP = new Set(["node_modules", ".git", ".next", "dist", ".turbo", "coverage", "out"]);

// The signatures of a cp1252 round trip of a UTF-8 character:
//   "â€" (U+00E2 U+20AC)  — an em dash or box-drawing byte pair
//   "Ã¢" / "Ã©" (U+00C3)   — any UTF-8 lead byte re-read as Latin-1
const hasSig = (s) =>
  s.includes("\u00E2\u20AC") || s.includes("\u00C3\u00A2") || s.includes("\u00C3\u00A9");

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
      continue;
    }
    if (!EXT.has(extname(name))) continue;
    const text = readFileSync(full, "utf8");
    if (!hasSig(text)) continue;
    text.split("\n").forEach((line, i) => {
      if (hasSig(line)) hits.push(`${relative(ROOT, full)}:${i + 1}`);
    });
  }
}
walk(ROOT);
console.log(hits.length === 0 ? "no corruption found" : hits.join("\n"));
console.log(`\ntotal lines: ${hits.length}`);
