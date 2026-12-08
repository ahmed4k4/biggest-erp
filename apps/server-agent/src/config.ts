/**
 * Configuration, read once at startup.
 *
 * ## Why every value is an environment variable
 *
 * The service runs on a head-office PC with no operator watching it. A connection
 * string or a `pg_dump` path compiled into the code would mean a rebuild to move the
 * database — and a rebuild on that machine is exactly what nobody wants. Nothing
 * here has a default that contains a secret: `DATABASE_URL` is required and the
 * service refuses to start without it, rather than falling back to a guess.
 *
 * ## Why the paths are separate from the database
 *
 * `backups/`, `archive/` and `logs/` are meant to live on a disk that survives a
 * reinstall — the spec puts them under `D:\CompanyData\`. They are configurable for
 * that reason, and `resolveDataDir` creates them on first run.
 */
import { join } from "node:path";

export interface AgentConfig {
  /** PostgreSQL connection string. Required. */
  databaseUrl: string;
  /** Directory for `backups/`, `archive/` and `logs/`. */
  dataDir: string;
  /** The `pg_dump` executable. Defaults to the one on PATH. */
  pgDumpPath: string;
  /** Where the local dashboard listens. Loopback only. */
  port: number;
  /** How many daily / weekly / monthly backups to keep. */
  retention: { daily: number; weekly: number; monthly: number };
  /** The cron expressions the scheduler uses. */
  cron: { backup: string; archive: string };
  /** Cloud API base, for the dashboard's connection indicator. */
  apiBase: string;
}

export class ConfigError extends Error {}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new ConfigError(`${key} is required (see apps/server-agent/.env.example).`);
  return value;
}

function positiveInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0)
    throw new ConfigError(`${key} must be a non-negative integer.`);
  return n;
}

/** Build the config, failing loudly on anything missing rather than guessing. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  return {
    databaseUrl: required(env, "DATABASE_URL"),
    dataDir: env.AGENT_DATA_DIR?.trim() || join(process.cwd(), "data"),
    pgDumpPath: env.PG_DUMP_PATH?.trim() || "pg_dump",
    port: positiveInt(env, "AGENT_PORT", 4001),
    retention: {
      daily: positiveInt(env, "AGENT_KEEP_DAILY", 7),
      weekly: positiveInt(env, "AGENT_KEEP_WEEKLY", 4),
      monthly: positiveInt(env, "AGENT_KEEP_MONTHLY", 12),
    },
    cron: {
      // 02:00 every day, and 03:00 on Mondays for the week that just ended.
      backup: env.AGENT_CRON_BACKUP?.trim() || "0 2 * * *",
      archive: env.AGENT_CRON_ARCHIVE?.trim() || "0 3 * * 1",
    },
    apiBase: env.AGENT_API_BASE?.trim() || "http://127.0.0.1:8787",
  };
}
