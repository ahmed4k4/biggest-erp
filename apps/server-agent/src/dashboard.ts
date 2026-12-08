/**
 * The local dashboard: one page on `127.0.0.1:4001`.
 *
 * ## What it answers, and why those three things
 *
 *   1. **When did the last backup happen, and did it work?** — the only question
 *      that matters at 08:59 if the database is lost at 09:00.
 *   2. **Is there disk space for tomorrow's?** — a backup that fills the disk
 *      takes the service down with it, so the free space is part of the backup's
 *      health, not a separate diagnostic.
 *   3. **Can we reach the database and the API?** — two different failures that
 *      look the same from a "service is running" indicator.
 *
 * ## Why it is a single page of HTML from a function
 *
 * No build step, no framework, no asset directory. The page is the smallest thing
 * that shows three numbers to the person standing at the head-office PC, and it
 * has to survive being served by a process that was just installed.
 *
 * ## Why POST /run is deliberately not a "fix" button
 *
 * It runs the same job the cron runs, through the same scheduler, so a manual run
 * and a scheduled run cannot diverge. It returns the outcome; it does not retry
 * or rotate anything extra.
 */
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { Pool } from "pg";
import { statfsSync } from "node:fs";
import { join } from "node:path";
import { backupFootprint, listBackups, type BackupKind } from "./backup.js";
import type { AgentConfig } from "./config.js";
import type { SchedulerHandle } from "./scheduler.js";

export interface DashboardOptions {
  port: number;
  config: AgentConfig;
  scheduler: SchedulerHandle;
  dataDir: string;
}

/** Free/total bytes of the volume holding `dir`, or null where the OS cannot say. */
export function diskUsage(dir: string): { freeBytes: number; totalBytes: number } | null {
  try {
    const stats = statfsSync(dir);
    return {
      freeBytes: Number(stats.bfree) * Number(stats.bsize),
      totalBytes: Number(stats.blocks) * Number(stats.bsize),
    };
  } catch {
    return null;
  }
}

/** `POST /health` exists on the worker; a 2xx there means "the API answers". */
async function apiReachable(apiBase: string): Promise<boolean> {
  try {
    const res = await fetch(`${apiBase}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** The shared shape of both JSON and the page: one snapshot, no hidden state. */
export interface Snapshot {
  lastBackup: { at: string; ok: boolean; detail?: string } | null;
  lastArchive: { at: string; ok: boolean; detail?: string } | null;
  backups: { files: number; bytes: number };
  pools: Record<BackupKind, { files: string[]; newest: string | null }>;
  disk: { freeBytes: number; totalBytes: number } | null;
  connections: { database: boolean; api: boolean };
}

async function databaseReachable(pool: Pool): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

export function createDashboardApp(options: DashboardOptions): Hono {
  const { config, scheduler, dataDir } = options;
  const backupsDir = join(dataDir, "backups");

  const snapshot = async (): Promise<Snapshot> => {
    const outcomes = scheduler.lastOutcomes();
    const last = (name: "backup" | "archive") => outcomes.find((o) => o.name === name) ?? null;

    const pool = new Pool({
      connectionString: config.databaseUrl,
      max: 1,
      connectionTimeoutMillis: 3000,
    });
    let database = false;
    try {
      database = await databaseReachable(pool);
    } finally {
      await pool.end().catch(() => {});
    }

    const pools: Snapshot["pools"] = {} as Snapshot["pools"];
    for (const kind of ["daily", "weekly", "monthly"] as const) {
      const names = listBackups({ root: backupsDir }, kind).sort();
      pools[kind] = { files: names, newest: names[names.length - 1] ?? null };
    }

    const backup = last("backup");
    const archive = last("archive");
    return {
      lastBackup: backup
        ? { at: backup.at, ok: backup.ok, ...(backup.detail ? { detail: backup.detail } : {}) }
        : null,
      lastArchive: archive
        ? { at: archive.at, ok: archive.ok, ...(archive.detail ? { detail: archive.detail } : {}) }
        : null,
      backups: backupFootprint({ root: backupsDir }),
      pools,
      disk: diskUsage(dataDir),
      connections: { database, api: await apiReachable(config.apiBase) },
    };
  };

  const app = new Hono();

  app.get("/api/state", async (c) => c.json(await snapshot()));

  app.post("/api/run/:job", async (c) => {
    const job = c.req.param("job");
    if (job !== "backup" && job !== "archive") {
      return c.json({ code: "UNKNOWN_JOB", title: `No such job: ${job}`, status: 400 }, 400);
    }
    const outcome = await scheduler.run(job);
    return c.json(outcome, outcome.ok ? 200 : 503);
  });

  app.get("/", async (c) => {
    const s = await snapshot();
    return c.html(renderPage(s));
  });

  return app;
}

/** Human-readable bytes; the dashboard is read by a person, not a parser. */
function human(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The page. Inline CSS only: no asset to go missing next to an installed service. */
export function renderPage(s: Snapshot): string {
  const badge = (ok: boolean) =>
    `<span class="pill ${ok ? "ok" : "bad"}">${ok ? "OK" : "FAILED"}</span>`;
  const backup = s.lastBackup
    ? `${badge(s.lastBackup.ok)} ${escapeHtml(s.lastBackup.at)}${s.lastBackup.detail ? ` — ${escapeHtml(s.lastBackup.detail)}` : ""}`
    : `<span class="pill bad">NEVER RUN</span>`;
  const archive = s.lastArchive
    ? `${badge(s.lastArchive.ok)} ${escapeHtml(s.lastArchive.at)}${s.lastArchive.detail ? ` — ${escapeHtml(s.lastArchive.detail)}` : ""}`
    : `<span class="pill">NOT YET</span>`;

  const disk = s.disk
    ? (() => {
        const used = s.disk.totalBytes - s.disk.freeBytes;
        const pct = s.disk.totalBytes > 0 ? Math.round((used / s.disk.totalBytes) * 100) : 0;
        const state = s.disk.freeBytes < 2 * 1024 * 1024 * 1024 ? "bad" : "ok";
        return `<span class="pill ${state}">${pct}% used</span> ${human(s.disk.freeBytes)} free of ${human(s.disk.totalBytes)}`;
      })()
    : "unavailable";

  const pools = (["daily", "weekly", "monthly"] as const)
    .map(
      (kind) =>
        `<tr><td>${kind}</td><td>${s.pools[kind].files.length}</td><td class="mono">${escapeHtml(s.pools[kind].newest ?? "—")}</td></tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>BIGGEST · Server Agent</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; padding: 32px; background: #fafafa; color: #111; }
  @media (prefers-color-scheme: dark) { body { background: #0b0b0b; color: #f2f2f2; } h1, table th { color: #f2f2f2; } }
  h1 { font-size: 20px; letter-spacing: .04em; margin: 0 0 20px; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .12em; opacity: .55; margin: 0 0 6px; }
  .grid { display: grid; gap: 16px; max-width: 780px; }
  .card { border: 1px solid rgba(128,128,128,.35); border-radius: 10px; padding: 14px 16px; }
  .pill { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: .08em; padding: 2px 7px; border-radius: 999px; background: rgba(128,128,128,.2); }
  .pill.ok { background: #1a7f37; color: #fff; }
  .pill.bad { background: #b42318; color: #fff; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 4px 0; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .1em; opacity: .6; }
  button { font: inherit; font-size: 13px; padding: 6px 12px; border-radius: 8px; border: 1px solid rgba(128,128,128,.5); background: transparent; color: inherit; cursor: pointer; }
</style>
</head>
<body>
<h1>BIGGEST · Server Agent</h1>
<div class="grid">
  <div class="card"><h2>Last backup</h2>${backup}</div>
  <div class="card"><h2>Last Excel archive</h2>${archive}</div>
  <div class="card"><h2>Disk</h2>${disk} · ${human(s.backups.bytes)} in ${s.backups.files} backup files</div>
  <div class="card"><h2>Connections</h2>Database ${badge(s.connections.database)} · API ${badge(s.connections.api)}</div>
  <div class="card">
    <h2>Backup pools</h2>
    <table><thead><tr><th>Pool</th><th>Files</th><th>Newest</th></tr></thead><tbody>${pools}</tbody></table>
  </div>
  <div class="card">
    <h2>Run now</h2>
    <form method="post" action="/api/run/backup"><button type="submit">Back up now</button></form>
  </div>
</div>
</body>
</html>`;
}

/**
 * Listen on the loopback interface only, and return a stop handle.
 *
 * `hostname: "127.0.0.1"` is required: `@hono/node-server` binds every interface
 * by default, and this page is an operational read-out of the company database.
 */
export function startDashboard(options: DashboardOptions): Promise<{ close: () => void }> {
  const app = createDashboardApp(options);
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, port: options.port, hostname: "127.0.0.1" }, () =>
      resolve({ close: () => void server.close() }),
    );
  });
}
