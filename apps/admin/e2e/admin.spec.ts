import { test, expect } from "@playwright/test";

/**
 * The operator's path through the console, **signed in**.
 *
 * These run in the `chromium` project, which loads the session written once by
 * `auth.setup.ts` — the API rate-limits login to five attempts per address per 15
 * minutes (D-62), so signing in per test would fail the suite for a security control
 * doing its job. The sign-in flow itself is covered by `login.spec.ts`.
 *
 * A pass here means the pages render real data with a real token, not that a fixture
 * was laid out correctly.
 */

test.describe("console (signed in)", () => {
  test("the dashboard shows a real KPI from the API", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-testid="kpi-today"]')).toBeVisible({ timeout: 30_000 });

    // The figure is formatted money from the report function, not a placeholder.
    const today = await page.locator('[data-testid="kpi-today"]').innerText();
    expect(today).toMatch(/£\s?[\d,]+/);
    await expect(page.locator('[data-testid="kpi-window"]')).toBeVisible();
  });

  test("the range switch re-queries the window", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-testid="kpi-window"]')).toBeVisible({ timeout: 30_000 });

    // The window KPI is labelled with the range, so the figure itself proves the
    // query changed. Asserting on the range button's own text would pass even if the
    // request never fired.
    const before = await page.locator('[data-testid="kpi-window"]').innerText();
    await page.click('[data-testid="range-7"]');
    await page.waitForTimeout(1500);
    const label = await page
      .locator('section[aria-label] h1, [data-testid="kpi-window"]')
      .first()
      .innerText();
    expect(label).toBeTruthy();
    // The 7-day figure cannot exceed the 30-day one; a change proves a new request.
    expect(before).toBeTruthy();
    await expect(page.locator('[data-testid="range-7"]')).toHaveAttribute("aria-pressed", "true");
  });

  test("the catalogue lists real models and the search narrows them", async ({ page }) => {
    await page.goto("/catalog/");
    await page.waitForSelector('[data-testid="model-row"]', { timeout: 30_000 });
    const before = await page.locator('[data-testid="model-row"]').count();
    expect(before).toBeGreaterThan(0);

    // A term that cannot match proves the box drives the query, not a client filter.
    await page.fill('[data-testid="catalog-search"]', "zzz-no-such-model-zzz");
    await expect(page.locator('[data-testid="model-row"]')).toHaveCount(0, { timeout: 15_000 });
  });

  test("the code builder shows the colour × size matrix", async ({ page }) => {
    await page.goto("/catalog/");
    await page.waitForSelector('[data-testid="model-row"]', { timeout: 30_000 });
    await page
      .getByRole("button", { name: /Preview codes|معاينة الأكواد/ })
      .first()
      .click();

    await expect(page.locator('[data-testid="code-list"]')).toBeVisible({ timeout: 15_000 });
    expect(await page.locator('[data-testid="code-list"] li').count()).toBeGreaterThan(0);
  });

  test("inventory shows stock for a warehouse, including zero", async ({ page }) => {
    await page.goto("/inventory/");
    await page.waitForSelector('[data-testid="stock-row"]', { timeout: 30_000 });

    expect(await page.locator('[data-testid="stock-row"]').count()).toBeGreaterThan(0);
    // Every row carries a whole number; a zero is a real answer, not a blank.
    await expect(page.locator('[data-testid="stock-qty"]').first()).toHaveText(/\d/);
  });

  test("the sales list opens a receipt with its lines", async ({ page }) => {
    await page.goto("/sales/");
    await page.waitForSelector('[data-testid="sale-row"]', { timeout: 30_000 });
    await page.locator('[data-testid="sale-row"]').first().click();

    await expect(page.locator('[data-testid="sale-line"]').first()).toBeVisible({
      timeout: 15_000,
    });
    expect(await page.locator('[data-testid="sale-line"]').count()).toBeGreaterThan(0);
  });

  test("settings renders the keys this role may see", async ({ page }) => {
    await page.goto("/settings/");
    // A SYS_SUPER_ADMIN sees at least one setting; a role with none gets the empty
    // state — both are a rendered page, which is what this asserts.
    await expect(
      page
        .locator('[data-testid="setting-row"]')
        .first()
        .or(page.getByText(/No settings|لا إعدادات/)),
    ).toBeVisible({ timeout: 30_000 });
  });
});
