#!/usr/bin/env node
/**
 * Production build: one self-contained `dist/index.js`.
 *
 * The service is a single Node process started by a service wrapper, so a bundle
 * has two jobs here: produce one file to point the wrapper at, and make the start
 * step independent of the working directory (a Windows Service starts in
 * `C:\Windows\System32`, not in the package folder).
 *
 * `pg` and `exceljs` stay external: both are CommonJS with dynamic `require`s
 * (`pg` loads its codecs, `exceljs` loads its readers) that a bundle resolves
 * incorrectly. They are ordinary production dependencies, so they are on disk
 * wherever the bundle runs. `node-cron` and `hono` are bundled.
 */
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  // ESM output with CommonJS deps: `require` is unavailable, so esbuild's shim
  // (below) is what makes the external `pg` import work.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);",
  },
  external: ["pg", "exceljs"],
  logLevel: "info",
});

console.log("build: dist/index.js");
