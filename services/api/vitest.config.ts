import { defineConfig } from "vitest/config";

/**
 * API tests run the real Hono app against the real Postgres container.
 *
 * There is no mock database and no mock RLS: `withRole` really does `SET LOCAL
 * ROLE authenticated`, so a policy bug fails a test here exactly as it would in
 * production (D-44). The only things faked are the two KV namespaces, which are
 * optional by design (D-46).
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    setupFiles: ["tests/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: ["src/index.ts", "src/types.ts", "src/**/*.d.ts", "tests/**"],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 85,
        branches: 80,
      },
    },
  },
});
