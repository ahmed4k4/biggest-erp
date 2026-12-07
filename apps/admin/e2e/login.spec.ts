import { test, expect } from "@playwright/test";

/**
 * The login page, exercised **signed out**.
 *
 * These run in the `chromium-anon` project, which has no stored session — the guard
 * would otherwise bounce every navigation straight to the dashboard and there would be
 * nothing to assert. No real credential is needed: a wrong PIN and an empty form are
 * both meaningful cases on their own.
 */
test.describe("login", () => {
  test("renders and refuses an empty submit", async ({ page }) => {
    await page.goto("/login/");
    await expect(page.locator('[data-testid="login-phone"]')).toBeVisible();
    // The button stays disabled until both fields have a value: no request, no error.
    await expect(page.locator('[data-testid="login-submit"]')).toBeDisabled();
  });

  test("an unauthenticated deep link redirects to login and keeps the destination", async ({
    page,
  }) => {
    await page.goto("/sales/");
    await page.waitForURL(/\/login/, { timeout: 20_000 });
    expect(page.url()).toContain("/login");
    expect(page.url()).toContain("next=");
  });

  test("a wrong PIN is refused with a message, not a crash", async ({ page }) => {
    const phone = process.env.ADMIN_PHONE ?? "";
    test.skip(!phone, "ADMIN_PHONE is not set");

    await page.goto("/login/");
    await page.fill('[data-testid="login-phone"]', phone);
    await page.fill('[data-testid="login-pin"]', "000000");
    await page.click('[data-testid="login-submit"]');

    // Either the credentials are refused, or the address is rate-limited — both are
    // the API saying no, and both must be shown rather than swallowed.
    await expect(page.locator('[data-testid="login-error"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="login-error"]')).not.toBeEmpty();
  });

  test("the API refuses a report request with no token", async ({ request }) => {
    const api = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8787";
    const res = await request.get(`${api}/v1/reports/dashboard`);
    expect(res.status()).toBe(401);
  });
});
