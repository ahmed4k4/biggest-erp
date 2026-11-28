#!/usr/bin/env node
/**
 * packages/db/scripts/reset.mjs — recreate the development database.
 *
 * NON-DESTRUCTIVE GUARD (Phase-2 resume protocol §2): if the target database
 * already contains tables, a `pg_dump` is written to
 * `dist/db-before-reset-YYYYMMDD-HHMMSS.sql` BEFORE the drop. If the dump fails,
 * the reset aborts — a reset must never be the reason data is unrecoverable.
 *
 * It only ever targets the database named in DATABASE_URL, which points at the
 * disposable container (D-21). It refuses to run against a host that is not
 * localhost unless ALLOW_REMOTE_RESET=1 is set explicitly.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");

const url = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest";

const parsed = new URL(url);
const dbName = parsed.pathname.replace(/^\//, "");
const isLocal =
  parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1";

if (!isLocal && process.env.ALLOW_REMOTE_RESET !== "1") {
  console.error(
    `Refusing to reset a non-local database (${parsed.hostname}).\n` +
      "Set ALLOW_REMOTE_RESET=1 only if you are certain.",
  );
  process.exit(1);
}

/** Build the admin connection string: same server, `postgres` database. */
function adminUrl() {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  return admin.toString();
}

async function tableCount() {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    const { rows } = await client.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'",
    );
    return rows[0].n;
  } catch {
    return 0; // database does not exist yet
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const existing = await tableCount();

  if (existing > 0) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
    const distDir = join(repoRoot, "dist");
    mkdirSync(distDir, { recursive: true });
    const dumpPath = join(distDir, `db-before-reset-${stamp}.sql`);

    console.log(`  dump   ${existing} tables -> ${dumpPath}`);
    try {
      const dump = execFileSync(
        "docker",
        ["exec", "biggest-db", "pg_dump", "-U", "postgres", "-d", dbName],
        { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
      );
      writeFileSync(dumpPath, dump, "utf8");
    } catch (error) {
      console.error("pg_dump failed — refusing to reset without a backup.");
      console.error(error.message);
      process.exit(1);
    }
  } else {
    console.log("  dump   skipped (database is empty or absent)");
  }

  const admin = new pg.Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [dbName],
  );
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  console.log(`Reset: database "${dbName}" recreated empty.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
