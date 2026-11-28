import { baseConfig } from "@biggest/config/eslint/base";

export default [
  ...baseConfig,
  {
    // The seed is a CLI: its progress line is the point of running it.
    files: ["seed/**/*.ts"],
    rules: { "no-console": "off" },
  },
  {
    // Node scripts: the base config is untyped, so `no-undef` needs the globals
    // declared explicitly for plain .mjs.
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        URL: "readonly",
        Buffer: "readonly",
      },
    },
    rules: { "no-console": "off", "no-undef": "off" },
  },
];
