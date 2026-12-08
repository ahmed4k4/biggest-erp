/**
 * The Server Agent's entry point: the head-office service (spec §5).
 *
 * ## What starts, in order
 *
 *   1. Config (`DATABASE_URL` is required and has no default — see `config.ts`).
 *   2. The data directories (`backups/`, `archive/`, `logs/`) on the durable disk.
 *   3. The scheduler, which owns the two cron jobs: a nightly `pg_dump` and the
 *      Monday-morning Excel archive for the week that just closed.
 *   4. The local dashboard on `127.0.0.1:4001`.
 *
 * ## Why it runs as a Windows Service
 *
 * The PC that holds this runs at a shop's head office with nobody logged into a
 * terminal. Windows Service Manager starts the process at boot and restarts it on
 * a crash, so the service never needs a console window. There is no service
 * wrapper dependency in this package: `srvany`-style tools, NSSM
 * (`nssm install BIGGEST-ServerAgent "<node>" "<path>\dist\index.js"`), or
 * `sc.exe create` + a wrapper are all thin enough to live in the deployment
 * notes rather than in the code. What the code does provide is the part a wrapper
 * cannot: **clean shutdown** on `SIGINT`/`SIGTERM` (what a service stop sends),
 * so a stop never interrupts a dump that is halfway through a file.
 *
 * ## Why the dashboard is loopback-only
 *
 * It reports the last backup, disk usage and the two connection states. That is
 * operational truth about the company's database, and a shop's wifi is shared
 * with customers. `hostname: "127.0.0.1"` is not a default here; it is the
 * decision.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";
import cron from "node-cron";
import { fileURLToPath } from "node:url";
import { loadConfig, type AgentConfig } from "./config.js";
import { isoWeek, runBackup, type BackupReport } from "./backup.js";
import { ensureArchiveRoot, weekWindow, writeWeekArchive, type ArchiveReport } from "./excel.js";
import { inventoryRows, salesRows, transferRows } from "./reports.js";
import { buildScheduler, type CronLike, type SchedulerHandle } from "./scheduler.js";
import { startDashboard } from "./dashboard.js";

/** The `node-cron` object narrowed to the one call the scheduler makes. */
const cronLike: CronLike = {
  schedule: (expression, task, options) => {
    const handle = cron.schedule(expression, task, options ?? {});
    return { stop: () => void handle.stop() };
  },
};

/** Create `backups/`, `archive/` and `logs/` under the data dir if they are missing. */
export function ensureDataDirs(dataDir: string): {
  backups: string;
  archive: string;
  logs: string;
} {
  const paths = {
    backups: join(dataDir, "backups"),
    archive: join(dataDir, "archive"),
    logs: join(dataDir, "logs"),
  };
  for (const dir of Object.values(paths)) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  return paths;
}

/** The week that just ended, relative to `now`: the archive runs on Monday. */
export function lastCompletedWeek(now: Date): { year: number; week: number } {
  const lastMonday = new Date(now);
  lastMonday.setUTCDate(now.getUTCDate() - 7);
  return isoWeek(lastMonday);
}

export interface Jobs {
  /** One daily dump into `backups/daily/`, then rotate the pool to 7. */
  runDailyBackup(): Promise<{ ok: boolean; detail: string }>;
  /** The three Excel files for the week that just ended. */
  runWeeklyArchive(): Promise<{ ok: boolean; detail: string }>;
}

/**
 * Bind the config to the real work: a fresh `Pool` per job, closed afterwards.
 *
 * The service does one job a day and one a week; holding a pool open for 23 hours
 * to save a connection handshake is a connection the database cannot tell apart
 * from a dead client. A short-lived pool that is always closed is the honest shape.
 */
export function createJobs(config: AgentConfig, options: { now?: () => Date } = {}): Jobs {
  const now = options.now ?? (() => new Date());
  const paths = ensureDataDirs(config.dataDir);

  return {
    async runDailyBackup() {
      const report = await runBackup({
        databaseUrl: config.databaseUrl,
        pgDumpPath: config.pgDumpPath,
        paths: { root: paths.backups },
        kind: "daily",
        keep: config.retention.daily,
        date: now(),
      });
      return describeBackup(report);
    },

    async runWeeklyArchive() {
      const { year, week } = lastCompletedWeek(now());
      const window = weekWindow(year, week);
      const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
      try {
        const report = await writeWeekArchive({
          archiveRoot: ensureArchiveRoot(paths.archive),
          window,
          salesRows: salesRows(pool, window),
          inventoryRows: inventoryRows(pool, window),
          transferRows: transferRows(pool, window),
        });
        return describeArchive(report);
      } finally {
        await pool.end();
      }
    },
  };
}

/** One line for the dashboard and the log; a zero-byte dump is a failure. */
function describeBackup(report: BackupReport): { ok: boolean; detail: string } {
  if (!report.ok) return { ok: false, detail: report.error ?? "backup failed" };
  const rotated = report.rotated.length ? `, rotated ${report.rotated.length}` : "";
  return { ok: true, detail: `${report.written} (${report.bytes} bytes${rotated})` };
}

function describeArchive(report: ArchiveReport): { ok: boolean; detail: string } {
  const rows = report.files.reduce((n, f) => n + f.rows, 0);
  return { ok: true, detail: `week ${report.week}: ${report.files.length} files, ${rows} rows` };
}

export interface Agent {
  config: AgentConfig;
  scheduler: SchedulerHandle;
  /** Stop the cron jobs and the dashboard listener. */
  stop(): void;
}

/**
 * Start everything. Returns once the dashboard is listening, so a service wrapper
 * knows the process is up (and a failed start is a failed start, not a crash later).
 */
export async function startAgent(env: NodeJS.ProcessEnv = process.env): Promise<Agent> {
  const config = loadConfig(env);
  const jobs = createJobs(config);
  const scheduler = buildScheduler({
    cron: cronLike,
    backupExpression: config.cron.backup,
    archiveExpression: config.cron.archive,
    runBackup: () => jobs.runDailyBackup(),
    runArchive: () => jobs.runWeeklyArchive(),
    timezone: "Africa/Cairo",
    log: (message) => console.log(`[agent] ${message}`),
  }).start();

  const dashboard = await startDashboard({
    port: config.port,
    config,
    scheduler,
    dataDir: config.dataDir,
  });

  console.log(`[agent] dashboard on http://127.0.0.1:${config.port}/`);
  console.log(`[agent] backup "${config.cron.backup}", archive "${config.cron.archive}"`);

  return {
    config,
    scheduler,
    stop() {
      scheduler.stop();
      dashboard.close();
    },
  };
}

/** Only run when executed as a program, never when a test imports this file. */
const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  startAgent()
    .then((agent) => {
      const shutdown = (signal: string) => {
        console.log(`[agent] ${signal} — stopping`);
        agent.stop();
        process.exit(0);
      };
      process.on("SIGINT", () => shutdown("SIGINT"));
      process.on("SIGTERM", () => shutdown("SIGTERM"));
    })
    .catch((error: unknown) => {
      // A missing DATABASE_URL is the common case, and it must read as advice.
      console.error(`[agent] failed to start: ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    });
}
