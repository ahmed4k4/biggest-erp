#!/usr/bin/env node
/**
 * Production build: the renderer (Vite → `renderer/`) and the main process
 * (esbuild → `dist/main/index.js`), nothing else.
 *
 * The renderer is built with `base: "./"` so the files it emits load correctly from
 * `file://` — but the app actually serves them over `http://127.0.0.1:4000`, which
 * is what lets `fetch("/api/...")` be a same-origin call with no CORS dance.
 *
 * `better-sqlite3` is copied by electron-builder as a production dependency, so it
 * is external here for the same reason it is external in dev: it is a native binary.
 */
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  minify: false,
  external: ["electron", "better-sqlite3", "node-thermal-printer"],
};

async function main() {
  await viteBuild({ configFile: "vite.config.ts" });
  await esbuild({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main/index.js" });
  console.log("build: renderer/ + dist/main/index.js");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
