/**
 * The scheduler.
 *
 * ## Why the jobs are injected
 *
 * `buildScheduler` receives the two functions it runs and a cron library, and does
 * nothing else. That makes "does the scheduler call the backup on the 02:00 tick"
 * a question a test can answer deterministically — with a fake cron that fires on
 * demand — instead of by waiting for a wall clock.
 *
 * ## Why a failed job does not stop the schedule
 *
 * A backup that fails today (disk full, `pg_dump` missing) must not take the service
 * down; tomorrow's run is the only thing that can recover it. So each job's result is
 * recorded, the error is logged, and the schedule keeps running. The dashboard reads
 * that record, which is how a human notices.
 */
export interface CronLike {
  schedule(
    expression: string,
    task: () => void,
    options?: { timezone?: string },
  ): { stop(): void };
}

export interface JobOutcome {
  name: "backup" | "archive";
  ok: boolean;
  at: string;
  detail?: string;
}

export interface JobResult {
  ok: boolean;
  detail?: string;
}

export interface SchedulerHandle {
  /** Stop both cron jobs. */
  stop(): void;
  /** Run one job now; the dashboard's "run now" button and the tests use this. */
  run(name: "backup" | "archive"): Promise<JobOutcome>;
  /** Most recent first, at most 20. */
  lastOutcomes(): JobOutcome[];
}

export interface SchedulerOptions {
  cron: CronLike;
  backupExpression: string;
  archiveExpression: string;
  runBackup: () => Promise<JobResult>;
  runArchive: () => Promise<JobResult>;
  timezone?: string;
  log?: (message: string) => void;
  now?: () => Date;
}

const KEEP_OUTCOMES = 20;

/** Build the scheduler WITHOUT starting it. Tests use this; the service uses `startScheduler`. */
export function buildScheduler(options: SchedulerOptions): SchedulerHandle & {
  start(): SchedulerHandle;
} {
  const outcomes: JobOutcome[] = [];
  const log = options.log ?? ((m: string) => console.log(m));
  const now = options.now ?? (() => new Date());
  const cronHandles: { stop(): void }[] = [];

  function record(outcome: JobOutcome): JobOutcome {
    outcomes.unshift(outcome);
    if (outcomes.length > KEEP_OUTCOMES) outcomes.length = KEEP_OUTCOMES;
    log(
      `[${outcome.name}] ${outcome.ok ? "ok" : "FAILED"}` +
        (outcome.detail ? `: ${outcome.detail}` : ""),
    );
    return outcome;
  }

  async function run(name: "backup" | "archive"): Promise<JobOutcome> {
    const at = now().toISOString();
    try {
      const result = name === "backup" ? await options.runBackup() : await options.runArchive();
      return record({ name, ok: result.ok, at, ...(result.detail ? { detail: result.detail } : {}) });
    } catch (error) {
      // A throw is a failure like any other; the schedule keeps going on purpose.
      return record({
        name,
        ok: false,
        at,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const handle: SchedulerHandle & { start(): SchedulerHandle } = {
    run,
    lastOutcomes: () => [...outcomes],
    stop() {
      for (const cronHandle of cronHandles) cronHandle.stop();
      cronHandles.length = 0;
    },
    start() {
      const cronOptions = options.timezone ? { timezone: options.timezone } : undefined;
      cronHandles.push(
        options.cron.schedule(options.backupExpression, () => void run("backup"), cronOptions),
        options.cron.schedule(options.archiveExpression, () => void run("archive"), cronOptions),
      );
      return handle;
    },
  };

  return handle;
}

/** Build and start. The service entry point calls this once. */
export function startScheduler(options: SchedulerOptions): SchedulerHandle {
  return buildScheduler(options).start();
}
