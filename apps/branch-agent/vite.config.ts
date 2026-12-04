import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./src/renderer", import.meta.url));

/**
 * The renderer build.
 *
 * `base: "./"` is required, not cosmetic: Electron loads the page from `file://`
 * in production, and the default `base: "/"` would resolve every asset from the
 * filesystem root.
 *
 * During `pnpm dev` this same dev server proxies `/api` to the local Hono server
 * (port 4000), so the renderer code never needs to know whether it is talking to
 * a dev server or the packaged app — it always calls a relative `/api/...`.
 */
export default defineConfig({
  root,
  base: "./",
  plugins: [react()],
  resolve: {
    // `root` is `src/renderer`, so the alias resolves `@/…` to the renderer's own
    // tree (`@/lib/api` → `src/renderer/lib/api`).
    alias: { "@": root },
  },
  server: {
    port: 4001,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4000",
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: fileURLToPath(new URL("./renderer", import.meta.url)),
    emptyOutDir: true,
  },
});
