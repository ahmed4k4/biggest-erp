// check-mojibake.mjs — byte-level mojibake detector (diagnostic).
//
// A file is "mojibake" when valid UTF-8 was decoded as Latin-1 and re-encoded.
// The tell-tale is the byte sequence C3 A2 E2 82 AC (the UTF-8 of "â€"), which is
// what an em dash (E2 80 94) becomes after the round trip. We look for the
// decoded string "â€" rather than for a rendering, so the console cannot lie.
import { readFileSync } from "node:fs";

const FILES = process.argv.slice(2);
if (FILES.length === 0) {
  console.error("usage: node scripts/check-mojibake.mjs <file...>");
  process.exit(2);
}

let bad = 0;
for (const file of FILES) {
  const text = readFileSync(file).toString("utf8");
  // U+00E2 (â) followed by U+20AC (€) is the signature; a lone "â" is legit Arabic
  // transliteration, so require the pair.
  const hits = text.split("\u00E2\u20AC").length - 1;
  const lone = text.split("\u00C3").length - 1;
  if (hits > 0 || lone > 0) {
    console.log(`${file}: mojibake=${hits} latin1-shell=${lone}`);
    bad += 1;
  } else {
    console.log(`${file}: clean`);
  }
}
process.exit(bad === 0 ? 0 : 1);
