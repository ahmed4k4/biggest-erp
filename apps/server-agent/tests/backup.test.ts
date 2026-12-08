import { afterEach, describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type spawn } from "node:child_process";
import {
  backupName,
  backupFootprint,
  isDumpName,
  isoWeek,
  listBackups,
  planRotation,
  rotate,
  runBackup,
  type BackupPaths,
} from "../src/backup";

/**
 * The backup rule, tested with a **fake `pg_dump`**.
 *
 * `runBackup` takes the `spawn` implementation as an input (`spawnProcess`), which
 * is the seam: a test supplies an `EventEmitter` shaped like a child process and
 * decides whether it writes a file, exits 1, or never starts. No database, no
 * PostgreSQL binaries, no waiting on a wall clock — and the three failures that
 * matter (exit 1, empty file, missing binary) are each a two-line case.
 *
 * The rotation is a pure function and is asserted directly: which backup a shop
 * loses is a policy, and a policy in an `if` statement nobody tested is how a shop
 * ends up with one backup instead of seven.
 */

const dirs: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "biggest-backup-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A `spawn` stand-in: an EventEmitter with the two members `dumpDatabase` uses.
 * `onClose` decides what the child reports; the dump file is created by the test.
 */
function fakeSpawn(options: {
  code: number | null;
  stderr?: string;
  writeBytes?: number;
  onError?: Error;
}): typeof spawn {
  const impl = ((command: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & {
      stderr: EventEmitter;
      args: string[];
    };
    child.stderr = new EventEmitter();
    child.args = args;
    // Defer so the listeners are attached before anything fires.
    setImmediate(() => {
      if (options.onError) {
        child.emit("error", options.onError);
        return;
      }
      if (options.stderr) child.stderr.emit("data", Buffer.from(options.stderr));
      // `-f <partial> <url>`: the partial path is the argument before the URL.
      const output = args[args.length - 2];
      if (options.code === 0 && output && options.writeBytes !== undefined) {
        writeFileSync(output, Buffer.alloc(options.writeBytes, 0x50));
      }
      child.emit("close", options.code);
    });
    void command;
    return child as unknown as ReturnType<typeof spawn>;
  }) as unknown as typeof spawn;
  return impl;
}

describe("backup rotation", () => {
  it("keeps the newest N and deletes the rest, oldest first", () => {
    const names = [
      "2026-12-01.dump",
      "2026-12-02.dump",
      "2026-12-03.dump",
      "2026-12-04.dump",
      "2026-12-05.dump",
    ];
    expect(planRotation(names, 3)).toEqual(["2026-12-01.dump", "2026-12-02.dump"]);
    expect(planRotation(names, 7)).toEqual([]);
  });

  it("treats keep = 0 as keep none, and a negative as the same", () => {
    const names = ["2026-12-05.dump", "2026-12-04.dump"];
    expect([...planRotation(names, 0)].sort()).toEqual([...names].sort());
    expect([...planRotation(names, -1)].sort()).toEqual([...names].sort());
  });

  it("sorts ISO week names numerically, not lexically by accident", () => {
    const weeks = ["2026-W01.dump", "2026-W02.dump", "2026-W09.dump", "2026-W10.dump"];
    expect(planRotation(weeks, 2)).toEqual(["2026-W01.dump", "2026-W02.dump"]);
    expect(backupName("weekly", new Date("2026-03-02T10:00:00Z"))).toBe("2026-W10.dump");
  });

  it("names a daily by date and a monthly by month", () => {
    const day = new Date(2026, 11, 7, 9, 0, 0);
    expect(backupName("daily", day)).toBe("2026-12-07.dump");
    expect(backupName("monthly", day)).toBe("2026-12.dump");
    expect(isoWeek(new Date(Date.UTC(2026, 0, 4)))).toEqual({ year: 2026, week: 1 });
  });

  it("rotates a real pool on disk and leaves non-dump files alone", () => {
    const root = tempRoot();
    const paths: BackupPaths = { root };
    mkdirSync(join(root, "daily"), { recursive: true });
    for (const name of ["2026-12-03.dump", "2026-12-04.dump", "2026-12-05.dump"]) {
      writeFileSync(join(root, "daily", name), "x");
    }
    writeFileSync(join(root, "daily", "notes.txt"), "keep me");

    const removed = rotate(paths, "daily", 2);
    expect(removed).toEqual(["2026-12-03.dump"]);
    expect(listBackups(paths, "daily")).toEqual(["2026-12-04.dump", "2026-12-05.dump"]);
    expect(existsSync(join(root, "daily", "notes.txt"))).toBe(true);
    expect(isDumpName("a/b.dump")).toBe(false);
  });
});

describe("dumpDatabase via runBackup", () => {
  it("writes the dump, renames away the .partial, and reports the size", async () => {
    const root = tempRoot();
    const report = await runBackup({
      databaseUrl: "postgresql://u:p@localhost/db",
      pgDumpPath: "pg_dump",
      paths: { root },
      kind: "daily",
      keep: 7,
      date: new Date(2026, 11, 7),
      spawnProcess: fakeSpawn({ code: 0, writeBytes: 64 }),
    });

    expect(report.ok).toBe(true);
    expect(report.written).toBe("2026-12-07.dump");
    expect(report.bytes).toBe(64);
    expect(report.rotated).toEqual([]);
    expect(existsSync(join(root, "daily", "2026-12-07.dump"))).toBe(true);
    expect(readdirSync(join(root, "daily"))).not.toContain("2026-12-07.dump.partial");
  });

  it("reports a non-zero exit as a failure and does not rotate", async () => {
    const root = tempRoot();
    mkdirSync(join(root, "daily"), { recursive: true });
    writeFileSync(join(root, "daily", "2026-12-01.dump"), "old");

    const report = await runBackup({
      databaseUrl: "postgresql://u:p@localhost/db",
      pgDumpPath: "pg_dump",
      paths: { root },
      kind: "daily",
      keep: 1,
      date: new Date(2026, 11, 7),
      spawnProcess: fakeSpawn({ code: 1, stderr: "password authentication failed" }),
    });

    expect(report.ok).toBe(false);
    expect(report.written).toBeNull();
    expect(report.error).toContain("password authentication failed");
    // The point of the whole file: yesterday's good backup survives a bad run.
    expect(listBackups({ root }, "daily")).toEqual(["2026-12-01.dump"]);
  });

  it("treats a zero-byte dump that exited 0 as a failure", async () => {
    const root = tempRoot();
    const report = await runBackup({
      databaseUrl: "postgresql://u:p@localhost/db",
      pgDumpPath: "pg_dump",
      paths: { root },
      kind: "daily",
      keep: 7,
      date: new Date(2026, 11, 7),
      spawnProcess: fakeSpawn({ code: 0, writeBytes: 0 }),
    });
    expect(report.ok).toBe(false);
    expect(report.error).toContain("empty file");
  });

  it("reports a missing pg_dump binary as a start error, not a crash", async () => {
    const root = tempRoot();
    const report = await runBackup({
      databaseUrl: "postgresql://u:p@localhost/db",
      pgDumpPath: "C:/no/such/pg_dump.exe",
      paths: { root },
      kind: "weekly",
      keep: 4,
      date: new Date(2026, 11, 7),
      spawnProcess: fakeSpawn({ code: null, onError: new Error("ENOENT") }),
    });
    expect(report.ok).toBe(false);
    expect(report.error).toContain("could not start");
  });

  it("counts the footprint across all three pools", async () => {
    const root = tempRoot();
    for (const kind of ["daily", "weekly", "monthly"]) {
      mkdirSync(join(root, kind), { recursive: true });
      writeFileSync(join(root, kind, "x.dump"), Buffer.alloc(10, 1));
    }
    expect(backupFootprint({ root })).toEqual({ files: 3, bytes: 30 });
  });
});
