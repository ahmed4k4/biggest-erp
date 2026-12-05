import { test as setup, expect } from "@playwright/test";

/**
 * Sign in once, and let every other test reuse the session.
 *
 * ## Why this exists
 *
 * The API rate-limits login to 5 attempts per address per 15 minutes (D-62) — a
 * deliberate security control, not something to widen for a test run. A suite that
 * signed in on every test would trip it by the sixth case and then fail for a reason
 * that has nothing to do with the code under test.
 *
 * So the login happens here, once, and the resulting `localStorage` is saved to
 * `e2e/.auth/admin.json`; every project that needs a session loads it. That is also
 * closer to how an operator works: sign in once, then move around.
 *
 * The login page itself is still exercised by the dedicated login tests, which run
 * without this state.
 */
const PHONE = process.env.ADMIN_PHONE ?? "";
const PIN = process.env.ADMIN_PIN ?? "";

setup("authenticate", async ({ page }) => {
  setup.skip(!PHONE || !PIN, "ADMIN_PHONE / ADMIN_PIN are not set");

  await page.goto("/login/");
  await page.fill('[data-testid="login-phone"]', PHONE);
  await page.fill('[data-testid="login-pin"]', PIN);
  await page.click('[data-testid="login-submit"]');

  // The dashboard rendering is the proof the token is good and stored.
  await expect(page.locator('[data-testid="kpi-today"]')).toBeVisible({ timeout: 30_000 });
  await page.context().storageState({ path: "e2e/.auth/admin.json" });
});
