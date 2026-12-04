import { defineConfig, devices } from "@playwright/test";

/**
 * Storefront E2E.
 *
 * ## Why `next dev` and not the exported `out/`
 *
 * The storefront is `output: "export"` (D-75): a static shell whose catalogue is
 * fetched by the browser. Testing the exported HTML with a bare static file server
 * would exercise the shell but NOT the hydration that calls the API — which is the
 * part these tests exist to prove. `next dev` serves the same code with hydration
 * enabled, so a passing test here means the real shopper's path works.
 *
 * ## The API must be running
 *
 * These tests use real data: the home page needs products, and checkout needs a
 * branch. `webServer` below starts Next; the API Worker is expected at
 * `NEXT_PUBLIC_API_URL` (see `.env.local`) and is NOT started here, because it needs
 * a database that Playwright cannot manage.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"]],
  timeout: 45_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // A dedicated port so it cannot collide with a dev server the developer is using.
  webServer: {
    command: "pnpm exec next dev --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
