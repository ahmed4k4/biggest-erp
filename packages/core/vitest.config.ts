import { defineConfig } from "vitest/config";

/**
 * Vitest config for @biggest/core.
 *
 * Two environments are exercised from one source:
 *   - `node` for the engine and its helpers (the normal case)
 *   - `jsdom` for `*.jsdom.test.ts`, which proves the engine behaves identically
 *     in a DOM and outside one — it ships to the browser, to Electron's
 *     renderer and to the seed script.
 *
 * Vitest 3+ replaced `environmentMatchGlobs` with `projects`, so the jsdom
 * subset is its own project with its own `include`.
 *
 * Coverage is gated at 95% **branches** for `src/code-template`, as the brief
 * requires. `types.ts` is excluded because it is a type-only module: it emits
 * no runtime code, so counting it as 0% would punish the report rather than
 * measure behaviour.
 */
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.jsdom.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "jsdom",
          environment: "jsdom",
          include: ["src/**/*.jsdom.test.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: ["src/code-template/**/*.ts", "src/domain/**/*.ts"],
      exclude: [
        "src/code-template/**/__tests__/**",
        "src/domain/**/__tests__/**",
        "src/code-template/index.ts",
        "src/domain/index.ts",
        "src/code-template/types.ts",
      ],
      thresholds: {
        branches: 95,
        functions: 95,
        lines: 95,
        statements: 95,
      },
    },
  },
});
