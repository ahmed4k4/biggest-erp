#!/usr/bin/env node
/**
 * packages/db/scripts/test-db.mjs — run the SQL assertion suites against the
 * live database.
 *
 *   supabase/tests/_assert.sql   the assertion helpers
 *   supabase/tests/invariants.sql   the five code-template invariants
 *   supabase/tests/rls.sql          the six RLS assertions (Phase 2 §5.D)
 *
 * Each file is executed with `psql -v ON_ERROR_STOP=1`, so the first failed
 * assertion stops the run and `psql` exits non-zero. Output is streamed so a
 * failing assertion is visible in the CI log with its name.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** Pipe one SQL file into psql inside the disposable container.
 *
 * Two modes:
 *   - default (local development): `docker exec biggest-db psql …`, no credentials
 *     needed and the container is already running.
 *   - `TEST_DB_HOST` set: connect to that server directly with `psql`. CI uses
 *     this, because a GitHub runner has no `biggest-db` container to exec into —
 *     Postgres is a service container on localhost.
 */
function psql(sql) {
  const host = process.env.TEST_DB_HOST;
  const args = host
    ? [
        "-h", host,
        "-p", process.env.TEST_DB_PORT ?? "5432",
        "-U", process.env.TEST_DB_USER ?? "postgres",
        "-d", process.env.TEST_DB_NAME ?? "biggest",
        "-v", "ON_ERROR_STOP=1",
        "-f", "-",
      ]
    : [
        "exec", "-i", "biggest-db", "psql",
        "-U", "postgres", "-d", "biggest",
        "-v", "ON_ERROR_STOP=1", "-f", "-",
      ];

  return spawnSync(host ? "psql" : "docker", args, {
    input: sql,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: host ? { ...process.env, PGPASSWORD: process.env.TEST_DB_PASSWORD ?? "postgres" } : process.env,
  });
}

const suites = [
  ["helpers", join(repoRoot, "supabase", "tests", "_assert.sql")],
  ["invariants", join(repoRoot, "supabase", "tests", "invariants.sql")],
  ["rls", join(repoRoot, "supabase", "tests", "rls.sql")],
  ["transactions", join(repoRoot, "supabase", "tests", "transactions.sql")],
  // Phase 4: RLS as the API's connection sees it (owner + SET LOCAL ROLE + claims).
  ["api_rls", join(repoRoot, "supabase", "tests", "api_rls.sql")],
];

let failed = 0;
let passed = 0;

// Helpers first: each suite needs the helpers already in the session, but psql
// runs one file per connection. The helpers are idempotent, so prepend them.
const helpers = readFileSync(suites[0][1], "utf8");

for (const [name, file] of suites.slice(1)) {
  const sql = `${helpers}\n${readFileSync(file, "utf8").replace(/^\uFEFF/, "")}`;
  const result = psql(sql);
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;

  // `api_rls.sql` reports through DO blocks as "ASSERT n PASS: ..."; the other
  // suites use the `_assert.sql` helper, whose PASS string is echoed (leading
  // spaces collapsed by psql's column formatting). Match either form.
  const passes = [
    ...output.matchAll(/(?:^|NOTICE:\s+)PASS\s+(.+)/gm),
    ...output.matchAll(/ASSERT \d+ PASS:\s*(.+)/g),
  ].map((m) => m[1].trim());
  const assertion = output.match(/ASSERTION FAILED: (.+)/);

  if (result.status !== 0) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    if (assertion) console.error(`      ${assertion[1]}`);
    else console.error(output.split("\n").slice(-12).join("\n"));
  } else {
    console.log(`PASS  ${name} (${passes.length} assertions)`);
    for (const p of passes) console.log(`      ✓ ${p}`);
    passed += passes.length;
  }
}

console.log(
  failed === 0
    ? `\ntest:db — ${passed} assertions passed, 0 failed.`
    : `\ntest:db — ${failed} suite(s) failed.`,
);

process.exit(failed === 0 ? 0 : 1);
