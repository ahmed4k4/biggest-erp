import { baseConfig } from "@biggest/config/eslint/base";

/**
 * The Server Agent is a Node service: `console` is its log sink and `process.env` is
 * how its connection string arrives. Neither is a lint error here.
 */
export default [
  { ignores: ["dist/**", "node_modules/**"] },
  ...baseConfig,
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        setTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        clearTimeout: "readonly",
      },
    },
    rules: { "no-console": "off" },
  },
];
