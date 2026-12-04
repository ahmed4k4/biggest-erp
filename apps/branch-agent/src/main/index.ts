import { app, BrowserWindow, shell } from "electron";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../db/migrate";
import { startLocalServer } from "./server";
import { createThermalPrinterAdapter, DEFAULT_PRINTER } from "./printer";
import { createHttpClient } from "../sync/engine";
import { createSyncLoop } from "../sync/loop";

/**
 * Electron main process (D-78).
 *
 * Three responsibilities, and nothing else:
 *   1. Open the local SQLite file (creating it on first run).
 *   2. Start the loopback Hono server on 127.0.0.1:4000.
 *   3. Show the window, pointed at that server (production) or at Vite (dev).
 *
 * The renderer runs with `contextIsolation` on, `nodeIntegration` off and
 * `sandbox` on: it is an ordinary web page talking to `/api`, not a page with a
 * handle on the machine's filesystem. A remote page navigated into the window gets
 * no privileges, and any link that is not loopback opens in the real browser.
 */

const here = dirname(fileURLToPath(import.meta.url));
/** `dist/main/` → the package root is two levels up. */
const packageRoot = join(here, "..", "..");
const isDev = !app.isPackaged && process.env.ELECTRON_DEV === "1";

/** Config values come from the environment, so no secret is compiled into the app. */
const API_BASE = process.env.BRANCH_API_BASE ?? "http://127.0.0.1:8787";
const PORT = Number(process.env.BRANCH_PORT ?? 4000);
const DEV_UI_URL = process.env.BRANCH_UI_URL ?? "http://127.0.0.1:4001/";

let server: { close: () => void } | null = null;
let loop: ReturnType<typeof createSyncLoop> | null = null;

/**
 * Where the database lives: `app.getPath('userData')` — per-user, survives updates,
 * and is NOT inside the installed (read-only) directory.
 */
function dbPath(): string {
  return process.env.BRANCH_DB_PATH ?? join(app.getPath("userData"), "branch.db");
}

async function startBackend() {
  const path = dbPath();
  const firstRun = !existsSync(path);
  const { sqlite, db } = createDb(path);

  // The device token lives in the SQLite file, in `device_state`, never in a
  // rendered bundle. It is read once here and handed to the HTTP client only.
  const state = db.$client
    .prepare(`SELECT device_token FROM device_state WHERE id = 'self'`)
    .get() as { device_token: string | null } | undefined;
  const token = state?.device_token ?? "";

  const http = createHttpClient({ apiBase: API_BASE, token });

  // Printer settings are read from the same `.env`-free environment as everything
  // else; with `enabled: false` every print attempt fails with a message, which is
  // the honest behaviour for a till whose printer has not been configured yet.
  const printer = await createThermalPrinterAdapter({
    ...DEFAULT_PRINTER,
    enabled: process.env.BRANCH_PRINTER_ENABLED === "1",
    interface: process.env.BRANCH_PRINTER_INTERFACE ?? DEFAULT_PRINTER.interface,
    type: process.env.BRANCH_PRINTER_TYPE ?? DEFAULT_PRINTER.type,
  });

  const identity = db.$client
    .prepare(
      `SELECT s.device_id, s.company_id, b.code AS branch_code, b.name_en AS branch_name
         FROM device_state s LEFT JOIN branches b ON b.id = s.branch_id WHERE s.id = 'self'`,
    )
    .get() as
    | {
        device_id: string | null;
        company_id: string | null;
        branch_code: string | null;
        branch_name: string | null;
      }
    | undefined;

  server = startLocalServer(
    {
      sqlite,
      db,
      http,
      printer,
      deviceId: identity?.device_id ?? "",
      storeName: process.env.BRANCH_STORE_NAME ?? "BIGGEST",
      branchName: identity?.branch_name ?? "Branch",
      branchCode: identity?.branch_code ?? "???",
      rendererDir: join(packageRoot, "renderer"),
    },
    PORT,
  );

  loop = createSyncLoop({
    sqlite,
    db,
    http,
    deviceId: identity?.device_id ?? "",
    intervalMs: 30_000,
    onStatus: (status) => {
      // Logged, not shown: the UI polls /api/status. Keeping a status window would
      // be a second source of truth for the same number.
      console.log(`[sync] online=${status.online} pending=${status.pending} seq=${status.lastSeq}`);
    },
  });
  // Only sync if there is somewhere to sync TO and a token to prove it.
  if (token) loop.start();

  if (firstRun) console.log(`[db] created ${path}`);
  return { token, path };
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#0b0b0b",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once("ready-to-show", () => win.show());

  // External links open in the real browser; the till window never leaves loopback.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    const allowed = isDev ? DEV_UI_URL : `http://127.0.0.1:${PORT}`;
    if (!url.startsWith(allowed)) {
      event.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });

  const target = isDev ? DEV_UI_URL : `http://127.0.0.1:${PORT}/`;
  void win.loadURL(target);
}

app.whenReady().then(async () => {
  await startBackend();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  loop?.stop();
  server?.close();
});

// A single instance per user profile: two tills sharing one SQLite file would
// corrupt the invoice sequence, which is the one number that must never repeat.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
