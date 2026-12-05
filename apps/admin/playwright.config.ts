import { defineConfig, devices } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * Load `.env.local` into the test process.
 *
 * Next reads it for the *server*, but Playwright's own process does not — so
 * `ADMIN_PHONE` would be empty and every login case would skip. Reading it here is
 * what makes the suite use a real operator instead of a fixture; the file is
 * git-ignored, so no credential is ever committed.
 */
function loadEnvLocal(): void {
  try {
    for (const line of readFileSync(new URL("./.env.local", import.meta.url), "utf8").split("\n")) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]!]) process.env[match[1]!] = match[2]!.trim();
    }
  } catch {
    /* no .env.local: the login cases will skip, which is the honest outcome */
  }
}
loadEnvLocal();

/**
 * Admin console E2E.
 *
 * ## Why `next dev` and not the exported `out/`
 *
 * The console is `output: "export"`: a static shell whose data is fetched by the
 * browser with the operator's token. Serving `out/` from a bare file server would
 * exercise the shell but not the login → fetch → render path these tests exist to
 * prove. `next dev` serves the same code with hydration enabled.
 *
 * ## The API must be running
 *
 * These tests use real data: login needs a user, the dashboard needs sales. The API
 * Worker is expected at `NEXT_PUBLIC_API_URL` (see `.env.example`) and is **not**
 * started here, because it needs a database Playwright cannot manage. A test that
 * cannot reach it says so and skips rather than failing a suite for an environment
 * reason.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://127.0.0.1:3200",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      // Chrome's Private Network Access blocks a page on one loopback port from
      // calling the API on another ("Permission was denied for this request to
      // access the `loopback` address space"). That is a browser policy, not an
      // application bug, and a real operator's browser is the same — so production
      // runs both behind one origin (a reverse proxy). For the test run the policy
      // is disabled here rather than reshaping the app around a test harness.
      args: [
        "--disable-features=BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights",
      ],
    },
  },
  projects: [
    // Signs in once and writes `e2e/.auth/admin.json` (see auth.setup.ts).
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/admin.json" },
      dependencies: ["setup"],
      // The login-page cases must start signed OUT, or the guard bounces them
      // straight to the dashboard and there is nothing to assert.
      testIgnore: /login\.spec\.ts/,
    },
    {
      name: "chromium-anon",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /login\.spec\.ts/,
    },
  ],
  webServer: {
    command: "pnpm exec next dev --port 3200",
    url: "http://127.0.0.1:3200",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
