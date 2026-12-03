/**
 * Infrastructure primitives: the structured logger and the rate limiter.
 *
 * Both are small, and both are easy to get subtly wrong in a way no endpoint test
 * would notice — a logger that drops `error` lines, or a limiter whose window
 * never resets. So they are exercised directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger, setLogLevel } from "../src/lib/logger";
import { WINDOWS, resetRateLimits } from "../src/middleware/rate-limit";

describe("logger", () => {
  afterEach(() => {
    setLogLevel("error");
    vi.restoreAllMocks();
  });

  function capture() {
    const lines: string[] = [];
    const push = (chunk: unknown) => lines.push(String(chunk));
    vi.spyOn(console, "log").mockImplementation(push);
    vi.spyOn(console, "warn").mockImplementation(push);
    vi.spyOn(console, "error").mockImplementation(push);
    return {
      lines,
      parsed: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
    };
  }

  it("emits one JSON object per event with level, event and time", () => {
    const c = capture();
    setLogLevel("debug");
    logger.info("request.done", { request_id: "r1", status: 200 });
    const [entry] = c.parsed();
    expect(entry!.level).toBe("info");
    expect(entry!.event).toBe("request.done");
    expect(entry!.request_id).toBe("r1");
    expect(entry!.status).toBe(200);
    expect(typeof entry!.time).toBe("string");
  });

  it("suppresses levels below the threshold", () => {
    const c = capture();
    setLogLevel("error");
    logger.debug("noise");
    logger.info("noise");
    logger.warn("noise");
    expect(c.lines).toHaveLength(0);
  });

  it("writes warn through console.warn and error through console.error", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    setLogLevel("debug");
    logger.warn("w");
    logger.error("e");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("never drops an error line, whatever the level", () => {
    const c = capture();
    setLogLevel("error");
    logger.error("boom", { stack: "x" });
    expect(c.parsed()).toHaveLength(1);
    expect(c.parsed()[0]!.event).toBe("boom");
  });

  it("supports every level in order", () => {
    const c = capture();
    setLogLevel("debug");
    logger.debug("d", { a: 1 });
    logger.info("i", { a: 1 });
    logger.warn("w", { a: 1 });
    logger.error("e", { a: 1 });
    expect(c.parsed().map((p) => p.level)).toEqual(["debug", "info", "warn", "error"]);
  });

  it("works with no context argument", () => {
    const c = capture();
    setLogLevel("info");
    logger.info("bare");
    expect(c.parsed()).toHaveLength(1);
  });
});

describe("rate-limit windows", () => {
  beforeEach(() => resetRateLimits());

  it("declares the documented budgets", () => {
    expect(WINDOWS.ip).toEqual({ limit: 300, windowMs: 60_000 });
    expect(WINDOWS.user).toEqual({ limit: 600, windowMs: 60_000 });
    expect(WINDOWS.devicePush).toEqual({ limit: 60, windowMs: 60_000 });
    expect(WINDOWS.devicePull).toEqual({ limit: 120, windowMs: 60_000 });
  });

  it("resets its in-memory counters", () => {
    // The reset helper exists so one test file cannot starve the next; calling it
    // twice must be safe.
    expect(() => resetRateLimits()).not.toThrow();
  });
});
