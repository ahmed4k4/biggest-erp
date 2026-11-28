#!/usr/bin/env node
/**
 * packages/db/scripts/migrate.mjs — apply the hand-written SQL migrations.
 *
 * Drizzle Kit's `migrate` only knows about the files it generated and keeps its
 * own journal in `drizzle/meta`. The Phase-2 DDL (triggers, partial indexes, RLS
 * policies, roles) is hand-written, so the authoritative runner is this script:
 * it applies `drizzle/*.sql` in filename order and records each in
 * `public._migrations`, exactly like Drizzle's own bookkeeping.
 *
 * It is idempotent: an already-applied file is skipped by name.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "..", "drizzle");

const url = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest";

const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (files.length === 0) {
  console.error("No migrations found in", migrationsDir);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });

async function main() {
  await client.connect();
  await client.query(`
    CREATE TABLE IF NOT EXISTS public._migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const { rows } = await client.query("SELECT name FROM public._migrations");
  const applied = new Set(rows.map((r) => r.name));

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`  skip   ${file} (already applied)`);
      continue;
    }
    const sql = readFileSync(join(migrationsDir, file), "utf8").replace(/^\uFEFF/, "");
    process.stdout.write(`  apply  ${file} ... `);
    const started = Date.now();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO public._migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`ok (${Date.now() - started} ms)`);
      count += 1;
    } catch (error) {
      await client.query("ROLLBACK");
      console.log("FAILED");
      console.error(`\n${file} failed:\n${error.message}`);
      process.exitCode = 1;
      break;
    }
  }

  console.log(count === 0 ? "Migrations: nothing to apply." : `Migrations: ${count} applied.`);
  await client.end();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await client.end();
  } catch {
    /* already closed */
  }
  process.exit(1);
});
