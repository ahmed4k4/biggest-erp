import { reactConfig } from "@biggest/config/eslint/react";

/**
 * The Branch Agent is two programs in one package: an Electron main process
 * (Node, no JSX) and a React renderer. One flat config covers both; `react`
 * rules simply do not fire on the main process files.
 */
export default [
  { ignores: ["dist/**", "release/**", "renderer/**", "node_modules/**"] },
  ...reactConfig,
  {
    // The main process runs in Electron's Node: `console` is the log sink, and a
    // worker file legitimately reads `process.env` for the API base.
    files: ["src/main/**/*.ts", "src/sync/**/*.ts", "src/db/**/*.ts", "scripts/**/*.mjs"],
    languageOptions: {
      // Node globals: these files are not browser code, so `console`, `process`
      // and `Buffer` exist and are not lint errors.
      globals: {
        console: "readonly",
        process: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
      },
    },
    rules: {
      "no-console": "off",
    },
  },
];
