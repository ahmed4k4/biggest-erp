import { FlatCompat } from "@eslint/eslintrc";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";
import { baseConfig } from "./base.mjs";

/**
 * Next.js App Router lint config.
 *
 * Two things make this non-obvious:
 *
 * 1. `eslint-config-next@15` is still published in the legacy (eslintrc) format:
 *    `core-web-vitals.js` is an object with an `extends` array, not a flat-config
 *    array. ESLint 9 consumes it through `FlatCompat`; importing it directly
 *    throws "nextCoreWebVitals.map is not a function".
 *
 * 2. That legacy config also *re-installs its own parser*
 *    (`eslint-config-next/parser`) for `.ts` files. That parser does not forward
 *    type information, so any rule needing it dies with "you have used a rule
 *    which requires type information". The house-rules block below therefore
 *    pins `@typescript-eslint/parser` explicitly, so our rules always run on the
 *    real TypeScript parser regardless of what Next set up.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({
  baseDirectory: __dirname,
  resolvePluginsRelativeTo: __dirname,
});

export const nextConfig = [
  ...baseConfig,
  ...compat.extends("next/core-web-vitals"),
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      // Re-assert the TS parser after Next's legacy config has run.
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: "module",
      },
    },
    rules: {
      // House rules layered ON TOP of Next's, so Next can never silently
      // re-enable `any` or console output.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@next/next/no-img-element": "error",
    },
  },
  {
    // Config files: plain TS, no React/Next rules needed.
    files: ["**/*.config.{ts,mts}"],
    rules: {
      "consistent-type-imports": "off",
    },
  },
];

export default nextConfig;
