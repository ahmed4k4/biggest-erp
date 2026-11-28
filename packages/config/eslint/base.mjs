import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Base flat config shared by every workspace package.
 *
 * Enforces the house rules from the skills protocol / agent-skills:
 *   - no `any` (use `unknown` + narrowing)
 *   - no console.log (use a logger, or a Toast in UI code)
 *   - no dead code
 *   - type-only imports must say so
 *
 * IMPORTANT: this config is deliberately **untyped** (no `parserOptions.project`).
 * Typed linting is slow and needs a tsconfig per file, and none of the rules here
 * need it. The consequence is that only *syntactic* rules may be enabled —
 * `consistent-type-imports` is syntactic and safe; anything from
 * `recommendedTypeChecked` would throw "you have used a rule which requires type
 * information". `tsc --noEmit` covers the type-aware checks instead.
 */
export const baseConfig = [
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/out/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/next-env.d.ts",
      "**/*.config.js",
      "**/*.config.cjs",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
      // Syntactic rule: safe in an untyped config.
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-debugger": "error",
      eqeqeq: ["error", "smart"],
      "prefer-const": "error",
      "no-var": "error",
    },
  },
  {
    // Config files are Node scripts: allow console and process.
    files: ["**/*.mjs", "**/*.cjs", "**/scripts/**"],
    rules: {
      "no-console": "off",
    },
  },
];

export default baseConfig;
