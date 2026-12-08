/**
 * Backups — `pg_dump`, and the retention policy that keeps them from filling the disk.
 *
 * ## The shape on disk
 *
 *     backups/daily/2026-12-05.dump
 *     backups/weekly/2026-W49.dump
 *     backups/monthly/2026-12.dump
 *
 * Three pools, each with its own count, exactly as the spec's policy says (7 daily,
 * 4 weekly, 12 monthly). They are separate folders rather than one dated list because
 * the question each answers is different: "yesterday", "last month's comparable week",
 * "the close of a month".
 *
 * ## Why the rotation is a pure function
 *
 * `planRotation` takes a list of names and a keep-count and returns what to delete.
 * It does no I/O, so the rule that decides which backup a shop loses is testable
 * without a database, a disk or a clock. `runBackup` is the thin part that calls
 * `pg_dump` and then feeds the real directory listing to that function.
 *
 * ## Why `pg_dump` is a child process and not a library
 *
 * A logical dump must be produced by the server's own version of `pg_dump`; a
 * mismatched client can silently omit objects. The service therefore runs the real
 * binary and checks its exit code — and, critically, **does not rotate on failure**:
 * deleting yesterday's good backup because today's attempt failed is how a shop ends
 * up with none.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

export type BackupKind = "daily" | "weekly" | "monthly";

/** `YYYY-Www` for a date, ISO-8601 week numbering (the week the archive uses too). */
export function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // Sunday → 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // nearest Thursday
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { year: d.getUTCFullYear(), week };
}

/** The file name for a backup of a given kind on a given day. */
export function backupName(kind: BackupKind, date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  if (kind === "daily") return `${y}-${m}-${d}.dump`;
  if (kind === "monthly") return `${y}-${m}.dump`;
  const { year, week } = isoWeek(date);
  return `${year}-W${String(week).padStart(2, "0")}.dump`;
}

/**
 * Which files a pool should delete to keep `keep` of them.
 *
 * Names sort chronologically by construction (`YYYY-MM-DD`, `YYYY-Www`, `YYYY-MM`),
 * so "newest `keep`" is the last `keep` entries after a plain sort — no date parsing
 * and no reliance on `mtime`, which a copied folder does not preserve.
 *
 * `keep = 0` means "keep none", which is a valid (if unusual) setting and must not be
 * read as "keep everything".
 */
export function planRotation(names: string[], keep: number): string[] {
  const sorted = [...names].sort();
  if (keep <= 0) return sorted;
  if (sorted.length <= keep) return [];
  return sorted.slice(0, sorted.length - keep);
}

export interface BackupPaths {
  /** The folder holding `daily/`, `weekly/`, `monthly/`. */
  root: string;
}

/** The folder for a kind, created on demand. */
export function poolDir(paths: BackupPaths, kind: BackupKind): string {
  const dir = join(paths.root, kind);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/** Every `.dump` file in a pool. */
export function listBackups(paths: BackupPaths, kind: BackupKind): string[] {
  const dir = join(paths.root, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith(".dump"));
}

/** Delete what the retention policy no longer needs. Returns the names removed. */
export function rotate(paths: BackupPaths, kind: BackupKind, keep: number): string[] {
  const dir = join(paths.root, kind);
  const doomed = planRotation(listBackups(paths, kind), keep);
  for (const name of doomed) rmSync(join(dir, name), { force: true });
  return doomed;
}

/** Only this shape of dump is ever rotated; anything else in the folder is left alone. */
export function isDumpName(name: string): boolean {
  return name.endsWith(".dump") && !name.includes("/") && !name.includes("\\");
}

export interface DumpResult {
  ok: boolean;
  path: string;
  bytes: number;
  /** The child's stderr, for the dashboard and the log. */
  error?: string;
}

/**
 * Run `pg_dump` into a temp file and move it into place on success.
 *
 * Writing to `<name>.partial` and renaming means a dump that dies halfway leaves no
 * file that looks complete — the next run overwrites the partial one, and the
 * rotation never sees a truncated backup as the newest.
 */
export function dumpDatabase(input: {
  databaseUrl: string;
  pgDumpPath: string;
  outputPath: string;
  spawnProcess?: typeof spawn;
}): Promise<DumpResult> {
  const spawnProcess = input.spawnProcess ?? spawn;
  const partial = `${input.outputPath}.partial`;

  return new Promise((resolve) => {
    let stderr = "";
    const child = spawnProcess(
      input.pgDumpPath,
      ["--no-owner", "--no-privileges", "-Fc", "-f", partial, input.databaseUrl],
      {
        stdio: ["ignore", "ignore", "pipe"],
      },
    );

    child.stderr?.on("data", (chunk: Buffer) => {
      // Bounded: a failing pg_dump can repeat a long error, and the log is a file.
      if (stderr.length < 4000) stderr += chunk.toString();
    });

    child.on("error", (error) => {
      rmSync(partial, { force: true });
      resolve({
        ok: false,
        path: input.outputPath,
        bytes: 0,
        error: `pg_dump could not start: ${error.message}`,
      });
    });

    child.on("close", (code) => {
      if (code !== 0) {
        rmSync(partial, { force: true });
        resolve({
          ok: false,
          path: input.outputPath,
          bytes: 0,
          error: stderr.trim() || `pg_dump exited ${code}`,
        });
        return;
      }
      try {
        // Rename only on success — see the header.
        renameSync(partial, input.outputPath);
        const bytes = statSync(input.outputPath).size;
        // A dump with a zero-length file is a failed dump that exited 0.
        if (bytes === 0) {
          resolve({
            ok: false,
            path: input.outputPath,
            bytes: 0,
            error: "pg_dump produced an empty file",
          });
          return;
        }
        resolve({ ok: true, path: input.outputPath, bytes });
      } catch (error) {
        resolve({ ok: false, path: input.outputPath, bytes: 0, error: String(error) });
      }
    });
  });
}

export interface BackupReport {
  kind: BackupKind;
  written: string | null;
  bytes: number;
  rotated: string[];
  ok: boolean;
  error?: string;
}

/**
 * One backup cycle: dump into the pool for `kind`, then rotate that pool only.
 *
 * The daily pool is rotated after every successful daily dump, the weekly pool after
 * every successful weekly one, and so on — never across pools, because the weekly
 * pool is what a month-end reconciliation reads.
 */
export async function runBackup(input: {
  databaseUrl: string;
  pgDumpPath: string;
  paths: BackupPaths;
  kind: BackupKind;
  keep: number;
  date?: Date;
  spawnProcess?: typeof spawn;
}): Promise<BackupReport> {
  const date = input.date ?? new Date();
  const dir = poolDir(input.paths, input.kind);
  const name = backupName(input.kind, date);
  const outputPath = join(dir, name);

  const result = await dumpDatabase({
    databaseUrl: input.databaseUrl,
    pgDumpPath: input.pgDumpPath,
    outputPath,
    ...(input.spawnProcess ? { spawnProcess: input.spawnProcess } : {}),
  });

  if (!result.ok) {
    // Deliberately no rotation on failure: see the file header.
    return {
      kind: input.kind,
      written: null,
      bytes: 0,
      rotated: [],
      ok: false,
      error: result.error,
    };
  }

  const rotated = rotate(input.paths, input.kind, input.keep);
  return { kind: input.kind, written: name, bytes: result.bytes, rotated, ok: true };
}

/** Total bytes across the pools, for the dashboard's disk panel. */
export function backupFootprint(paths: BackupPaths): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const kind of ["daily", "weekly", "monthly"] as const) {
    const dir = join(paths.root, kind);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      files += 1;
      bytes += statSync(join(dir, name)).size;
    }
  }
  return { files, bytes };
}
