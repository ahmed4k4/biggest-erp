import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Unit tests for the admin console.
 *
 * `include` is scoped to `tests/` on purpose: the Playwright specs in `e2e/` are a
 * different runner with a different `test` global, and vitest picking them up fails
 * every suite with "Playwright Test did not expect test() to be called here".
 * Two runners, two directories, no overlap.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/fonts.ts"],
    },
  },
});
