/**
 * Structured logging.
 *
 * One line of JSON per event, with the request id attached by the caller. Why not
 * `console.log`: Workers Logs and any log drain both parse JSON, and a
 * `console.log("user", id)` string is unqueryable. Why not a logging library:
 * this is ~30 lines, has no allocation on the hot path when the level is off,
 * and does not pull a dependency into a Worker bundle.
 *
 * `logger.error` is the only level that must never be silenced: the onError
 * handler relies on it for the 5xx audit trail.
 *
 * `console` is a plain global (declared in `globals.d.ts`): the Worker tsconfig
 * has neither the DOM lib nor Node types, so it has to be described once.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Runtime override, used by the test setup to silence request logs. */
let levelOverride: LogLevel | null = null;
export function setLogLevel(level: LogLevel): void {
  levelOverride = level;
}

function threshold(): number {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const raw = (levelOverride ?? proc?.env?.API_LOG_LEVEL ?? "info") as LogLevel;
  return ORDER[raw] ?? ORDER.info;
}
export interface LogContext {
  request_id?: string;
  user_id?: string;
  device_id?: string;
  route?: string;
  status?: number;
  duration_ms?: number;
  [key: string]: unknown;
}
function emit(level: LogLevel, event: string, ctx: LogContext = {}): void {
  if (ORDER[level] < threshold()) return;
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...ctx });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  // eslint-disable-next-line no-console -- this module *is* the console writer
  else console.log(line);
}
export const logger = {
  debug: (event: string, ctx?: LogContext) => emit("debug", event, ctx),
  info: (event: string, ctx?: LogContext) => emit("info", event, ctx),
  warn: (event: string, ctx?: LogContext) => emit("warn", event, ctx),
  error: (event: string, ctx?: LogContext) => emit("error", event, ctx),
};
