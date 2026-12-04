#!/usr/bin/env node
/**
 * Dev runner: Vite (renderer, :4001) + esbuild (main process) + Electron.
 *
 * Why three processes:
 *   - Vite serves the React app with HMR; it proxies `/api` to :4000.
 *   - esbuild bundles the Electron main process to `dist/main/index.js`. It is not
 *     type-checked here (that is `pnpm typecheck`); it only has to run.
 *   - Electron loads the Vite URL, so a renderer change is visible without a rebuild.
 *
 * `main` and `preload` are bundled as CommonJS-compatible ESM with the native
 * `better-sqlite3` left EXTERNAL: it is a compiled `.node` binding and cannot be
 * bundled.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { createServer } from "vite";

const require = createRequire(import.meta.url);

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  sourcemap: true,
  // Native and Electron-provided modules must never be bundled.
  external: ["electron", "better-sqlite3", "node-thermal-printer"],
};

async function bundleMain() {
  await build({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main/index.js" });
}

async function main() {
  await bundleMain();

  const vite = await createServer({ configFile: "vite.config.ts" });
  await vite.listen();
  const url = vite.resolvedUrls?.local?.[0] ?? "http://127.0.0.1:4001/";

  const electronPath = require("electron");
  const child = spawn(electronPath, ["."], {
    stdio: "inherit",
    env: { ...process.env, ELECTRON_DEV: "1", BRANCH_UI_URL: url },
  });

  child.on("exit", async () => {
    await vite.close();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
