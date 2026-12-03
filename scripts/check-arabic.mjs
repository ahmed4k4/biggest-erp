// check-arabic.mjs — prove that Arabic literal in a source file is real Arabic
// (U+06xx/U+0621–U+064A) and not a Latin-1 double-encoding.
import { readFileSync } from "node:fs";

const file = process.argv[2];
const pattern = process.argv[3];
const text = readFileSync(file, "utf8");
const line = text.split("\n").find((l) => l.includes(pattern));
if (!line) {
  console.log("NOT FOUND");
  process.exit(1);
}
const codepoints = [...line].map((c) => c.codePointAt(0));
const arabic = codepoints.filter((cp) => cp >= 0x0621 && cp <= 0x0652).length;
const latin1Junk = codepoints.filter((cp) => cp >= 0x00c0 && cp <= 0x00ff).length;
console.log("line:", JSON.stringify(line.trim()));
console.log("arabic codepoints:", arabic, "| latin-1 suspects:", latin1Junk);
console.log(arabic > 0 && latin1Junk === 0 ? "REAL ARABIC" : "SUSPECT");
