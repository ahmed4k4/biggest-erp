// validate-workflow.mjs — parse and sanity-check the CI workflow.
//
// GitHub only tells you a workflow is malformed *after* you push it, which is the
// worst time to find out. This checks the structure we actually depend on:
// the triggers exist, the jobs exist, `smoke` waits for `gates`, and every `run`
// step is non-empty.
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const FILE = ".github/workflows/ci.yml";
const doc = parse(readFileSync(FILE, "utf8"));

const problems = [];

// `on:` is parsed as the boolean `true` by YAML 1.1 parsers, so accept both.
const on = doc.on ?? doc[true];
if (!on) problems.push("missing `on:` trigger block");
else {
  if (!on.pull_request) problems.push("`on.pull_request` missing");
  if (!on.push) problems.push("`on.push` missing");
  const prBranches = on.pull_request?.branches ?? [];
  for (const b of ["main", "develop"]) {
    if (!prBranches.includes(b)) problems.push(`on.pull_request.branches missing ${b}`);
  }
}

const EXPECTED = ["gates", "smoke", "security"];
const jobs = doc.jobs ?? {};
for (const name of EXPECTED) {
  if (!jobs[name]) problems.push(`job \`${name}\` missing`);
}
if (jobs.smoke && jobs.smoke.needs !== "gates") {
  problems.push("`smoke` must run after `gates` (needs: gates)");
}

for (const [name, job] of Object.entries(jobs)) {
  if (!job.runs-on) problems.push(`job ${name}: no runs-on`);
  if (!Array.isArray(job.steps) || job.steps.length === 0) {
    problems.push(`job ${name}: no steps`);
    continue;
  }
  for (const step of job.steps) {
    const label = step.name ?? step.uses ?? "(unnamed step)";
    if (step.run !== undefined && String(step.run).trim() === "") {
      problems.push(`job ${name}: step "${label}" has an empty run block`);
    }
    if (step.run === undefined && step.uses === undefined) {
      problems.push(`job ${name}: step "${label}" has neither run nor uses`);
    }
  }
}

const pg = jobs.gates?.services?.postgres;
if (!pg) problems.push("gates: no postgres service");
else {
  if (!pg.image?.startsWith("postgres:")) problems.push("gates: postgres image is not postgres:*");
  if (!JSON.stringify(pg.options ?? "").includes("pg_isready")) {
    problems.push("gates: postgres healthcheck does not use pg_isready");
  }
}

if (problems.length > 0) {
  console.error(`${FILE}: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`${FILE}: OK — jobs ${Object.keys(jobs).join(", ")}`);
console.log(`  gates steps: ${jobs.gates.steps.length}, smoke needs: ${jobs.smoke.needs}`);
