// fix-mojibake.mjs — repair UTF-8 text that was decoded as Windows-1252 and
// re-encoded, e.g. "â€"" -> "—". Operates on the file as a byte buffer so it
// cannot re-introduce a BOM.
//
// Usage: node scripts/fix-mojibake.mjs <file>
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const buf = readFileSync(file);

// Decode as cp1252, re-encode as utf8: the inverse of the corruption.
const cp1252 = new TextDecoder("windows-1252", { fatal: false });
const decoded = cp1252.decode(buf);

// A round trip is only valid where the result re-decodes identically; the
// corruption is exactly the case where cp1252 bytes spell valid UTF-8.
const repaired = Buffer.from(decoded, "utf8");

// Only write when the repair actually removes the tell-tale pair.
const before = buf.toString("utf8");
const after = repaired.toString("utf8");
const beforeHits = before.split("\u00E2\u20AC").length - 1;
const afterHits = after.split("\u00E2\u20AC").length - 1;

if (afterHits >= beforeHits) {
  console.log(`${file}: nothing to repair (pairs ${beforeHits} -> ${afterHits})`);
  process.exit(0);
}

// Never write a BOM, whatever the source had.
const out =
  repaired.length >= 3 && repaired[0] === 0xef && repaired[1] === 0xbb && repaired[2] === 0xbf
    ? repaired.subarray(3)
    : repaired;

writeFileSync(file, out);
console.log(`${file}: repaired (pairs ${beforeHits} -> ${afterHits})`);
