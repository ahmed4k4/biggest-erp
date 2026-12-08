import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Branch Agent tests.
 *
 * They run in plain Node against a **real SQLite file** in a temp directory, not
 * a mock: the local sale path (invoice number, ledger, outbox) is the one place a
 * branch's money is decided, and a stub database would not prove the transaction
 * actually rolls back together. `better-sqlite3` is synchronous, so a test can
 * inspect the file it just wrote.
 *
 * Electron itself is never started: nothing under test imports `electron`, and
 * the modules take their paths from arguments so they are usable from a test run.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // One SQLite file per suite is fine (each test makes its own), but the
    // outbox/sync tests must not race on a shared counter.
    fileParallelism: false,
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/db/**/*.ts", "src/sync/**/*.ts", "src/main/sales.ts", "src/main/eta.ts", "src/main/printer.ts"],
      exclude: ["src/**/*.d.ts", "tests/**"],
    },
  },
});
