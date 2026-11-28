// Dump the exact code points of every currency string in the source tree.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === "out" || entry === ".git")
      continue;
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(entry)) files.push(p);
  }
};
walk("packages");
walk("apps");

for (const file of files) {
  const src = readFileSync(file, "utf8");
  // Any string literal containing Arabic letters and a full stop.
  for (const m of src.matchAll(/"([^"\n]*[\u0600-\u06FF][^"\n]*)"/g)) {
    const s = m[1];
    if (!/[.\u00B7]/.test(s)) continue;
    if (s.length > 24) continue;
    const points = [...s]
      .map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"))
      .join(" ");
    process.stdout.write(`${file}\n   "${s}"  ->  ${points}\n`);
  }
}
