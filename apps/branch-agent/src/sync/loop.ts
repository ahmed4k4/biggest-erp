import type { LocalDb, LocalSqlite } from "../db/migrate";
import { runSyncCycle, getSyncStatus, type HttpClient, type SyncStatus } from "./engine";

/**
 * The background loop (D-80).
 *
 * Every 30 seconds: attempt one push+pull cycle. If it throws, the till does not
 * care — it keeps selling, and the error is recorded for the status panel. That
 * non-blocking property is the entire point of the Branch Agent: the loop is an
 * *optimisation* on top of a till that already works without it.
 *
 * ## Why `setInterval` in the main process and not a worker
 *
 * The work is a handful of HTTP calls and synchronous SQLite writes; a worker would
 * add a message-passing layer to protect an event loop that is already idle between
 * keystrokes. The one risk — a slow cycle overlapping the next tick — is handled by
 * the `running` guard, which skips a tick rather than starting a second cycle.
 *
 * ## Why the status is also exposed
 *
 * The cashier needs to see "12 sales waiting to sync" and whether the line is up.
 * The loop therefore records its outcome, and the local API reads it; no IPC is
 * needed because the UI already talks to the local server.
 */

export interface SyncLoopOptions {
  sqlite: LocalSqlite;
  db: LocalDb;
  http: HttpClient;
  deviceId: string;
  intervalMs?: number;
  /** Called after every cycle, for logging or a status broadcast. */
  onStatus?: (status: SyncStatus) => void;
}

export interface SyncLoop {
  /** Run one cycle immediately (the "Sync now" button). */
  cycle(): Promise<SyncStatus>;
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

export function createSyncLoop(options: SyncLoopOptions): SyncLoop {
  const intervalMs = options.intervalMs ?? 30_000;
  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let lastStatus: SyncStatus = {
    online: true,
    pending: 0,
    failed: 0,
    lastSeq: 0,
    lastPullAt: null,
    lastPushAt: null,
    lastError: null,
    deviceId: null,
    paired: false,
  };

  async function cycle(): Promise<SyncStatus> {
    if (running) return lastStatus;
    running = true;
    let online = true;
    try {
      await runSyncCycle(options.sqlite, options.db, options.http, { deviceId: options.deviceId });
    } catch (error) {
      // "Offline" is the normal state of a branch; it is not an error to shout about.
      online = false;
      const message = error instanceof Error ? error.message : String(error);
      options.onStatus?.({ ...lastStatus, online: false, lastError: message });
    } finally {
      running = false;
    }

    lastStatus = await getSyncStatus(options.db, online);
    options.onStatus?.(lastStatus);
    return lastStatus;
  }

  return {
    cycle,
    start() {
      if (timer) return;
      // First cycle shortly after boot, then every 30 s.
      timer = setInterval(() => {
        void cycle().catch(() => {
          /* recorded in status; a failed tick must never crash the till */
        });
      }, intervalMs);
      // Electron keeps the process alive for the server; the timer must not.
      timer.unref?.();
      void cycle().catch(() => {});
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    isRunning: () => running,
  };
}
