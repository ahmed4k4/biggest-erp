// repair-cp1252.mjs — repair UTF-8 text that was decoded as Windows-1252 and
// re-encoded ("â€"" -> "—", "â€¦" -> "…").
//
// The corruption is: original UTF-8 bytes -> decoded as cp1252 -> re-encoded as
// UTF-8. To undo it, encode each character back to its cp1252 byte and decode
// those bytes as UTF-8.
//
// Node has no cp1252 *encoder*, and latin1 is wrong for 0x80–0x9F (that range is
// where cp1252 puts €, …, —, ™, the curly quotes, …). So the reverse table is
// spelled out below.
//
// Safety: a line is rewritten only if the repair removes every tell-tale and
// introduces no U+FFFD. A BOM is never written.
//
// Usage: node scripts/repair-cp1252.mjs <file> [<file>...]
import { readFileSync, writeFileSync } from "node:fs";

/** cp1252 byte -> Unicode, for the range latin1 gets wrong. */
const CP1252_HIGH = new Map([
  [0x80, 0x20ac], [0x82, 0x201a], [0x83, 0x0192], [0x84, 0x201e],
  [0x85, 0x2026], [0x86, 0x2020], [0x87, 0x2021], [0x88, 0x02c6],
  [0x89, 0x2030], [0x8a, 0x0160], [0x8b, 0x2039], [0x8c, 0x0152],
  [0x8e, 0x017d], [0x91, 0x2018], [0x92, 0x2019], [0x93, 0x201c],
  [0x94, 0x201d], [0x95, 0x2022], [0x96, 0x2013], [0x97, 0x2014],
  [0x98, 0x02dc], [0x99, 0x2122], [0x9a, 0x0161], [0x9b, 0x203a],
  [0x9c, 0x0153], [0x9e, 0x017e], [0x9f, 0x0178],
]);
/** Unicode -> cp1252 byte. */
const TO_BYTE = new Map([...CP1252_HIGH].map(([byte, cp]) => [cp, byte]));

const TELL = /\u00E2\u20AC|\u00C3[\u00A2\u00A9\u00A8\u00B4\u00BC\u00B6]/;

/** Encode a JS string as cp1252 bytes; returns null if a char is not in cp1252. */
function encodeCp1252(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i);
    if (cp === undefined) return null;
    if (cp <= 0xff) {
      bytes[i] = cp;
    } else {
      const mapped = TO_BYTE.get(cp);
      if (mapped === undefined) return null;
      bytes[i] = mapped;
    }
  }
  return Buffer.from(bytes);
}

let changed = 0;
for (const file of process.argv.slice(2)) {
  const text = readFileSync(file).toString("utf8");
  if (!TELL.test(text)) {
    console.log(`${file}: clean`);
    continue;
  }

  let repaired = 0;
  const out = text.split("\n").map((line) => {
    if (!TELL.test(line)) return line;
    const bytes = encodeCp1252(line);
    if (!bytes) return line;
    const fixed = bytes.toString("utf8");
    if (fixed.includes("\uFFFD") || TELL.test(fixed)) return line;
    repaired += 1;
    return fixed;
  });

  if (repaired === 0) {
    console.log(`${file}: tell-tale present but nothing safely repairable`);
    continue;
  }

  let buf = Buffer.from(out.join("\n"), "utf8");
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    buf = buf.subarray(3);
  }
  writeFileSync(file, buf);
  changed += 1;
  console.log(`${file}: repaired ${repaired} line(s)`);
}
console.log(`\n${changed} file(s) rewritten`);
