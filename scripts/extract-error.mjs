// extract-error.mjs — pull the "error"/"name" fields out of the last
// request.unhandled log line, so a 500 is diagnosed from its real message.
import { readFileSync } from "node:fs";

const text = readFileSync(process.argv[2], "utf8");
const lines = text
  .split("\n")
  .filter((l) => l.includes('"request.unhandled"'))
  .map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  })
  .filter(Boolean);

if (lines.length === 0) {
  console.log("no request.unhandled lines found");
  process.exit(0);
}
const last = lines[lines.length - 1];
console.log("route   :", last.route);
console.log("name    :", last.name);
console.log("error   :", last.error);
if (last.stack) console.log("stack   :\n" + String(last.stack).split("\n").slice(0, 6).join("\n"));
