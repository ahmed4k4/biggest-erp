/**
 * Structured logging — one JSON object per line.
 *
 * `console.log` is banned by the lint config and by the brief; every write goes
 * through this logger so the shape is uniform and a log aggregator can index it
 * without a parser per message.
 *
 * It writes with `console.info` / `console.error`, which the Workers runtime maps
 * to its own log sink; no `node:process`, so the same module runs in the worker
 * and under vitest.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogFields {
  [key: string]: unknown;
}

const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let threshold: LogLevel = "info";

export function setLogLevel(level: LogLevel): void {
  threshold = level;
}

function emit(level: LogLevel, message: string, fields: LogFields = {}): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[threshold]) return;

  const line = JSON.stringify({ ts: new Date().toISOString(), level, message, ...fields });

  // eslint-disable-next-line no-console -- the logger is the one allowed sink.
  if (level === "error" || level === "warn") console.error(line);
  // eslint-disable-next-line no-console
  else console.info(line);
}

export const logger = {
  debug: (message: string, fields?: LogFields) => emit("debug", message, fields),
  info: (message: string, fields?: LogFields) => emit("info", message, fields),
  warn: (message: string, fields?: LogFields) => emit("warn", message, fields),
  error: (message: string, fields?: LogFields) => emit("error", message, fields),
};
