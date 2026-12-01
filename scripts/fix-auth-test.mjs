// fix-auth-test.mjs — wire the KV-aware reset into auth.test.ts.
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "services/api/tests/auth.test.ts";
let s = readFileSync(FILE, "utf8");

s = s.replace('import { TEST_ENV } from "./setup";', 'import { TEST_ENV, testKV } from "./setup";');

s = s.replace(
  "await loadFixtures(); resetLoginLimitsKv(testKV);});",
  "await loadFixtures();\n  // KV-backed counters (per-IP, per-phone) survive a plain in-memory reset.\n  await resetLoginLimitsKv(testKV);\n});",
);

writeFileSync(FILE, s);
console.log("auth.test.ts patched");
