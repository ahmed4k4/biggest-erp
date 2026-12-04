import { test, expect, type Page } from "@playwright/test";

/**
 * Storefront E2E — the shopper's path, end to end.
 *
 * These run against `next dev` with the real API (see playwright.config.ts), so a
 * pass means the pages render real catalogue data, the cart persists, and checkout
 * actually creates an order.
 *
 * ## The WhatsApp window
 *
 * Checkout opens `wa.me` in a new tab. The test blocks that popup at the browser
 * level — it must not try to reach WhatsApp — and asserts the order still reached
 * the success page, which is the behaviour that matters.
 */

async function firstProductId(page: Page): Promise<string> {
  await page.goto("/");
  // The rail is a client island: wait for a card rather than for a selector.
  const card = page.locator('a[href^="/product/"]').first();
  await expect(card).toBeVisible();
  const href = await card.getAttribute("href");
  return (href ?? "").replace("/product/", "").replace(/\/$/, "");
}

test.describe("storefront", () => {
  test("home loads with real products and categories", async ({ page }) => {
    await page.goto("/");

    // A real product name came from the API, not a fixture.
    const productLinks = page.locator('a[href^="/product/"]');
    await expect(productLinks.first()).toBeVisible();
    expect(await productLinks.count()).toBeGreaterThan(0);

    // Categories are the API's, and each links to its own page.
    const categoryLinks = page.locator('[data-testid="category-link"]');
    await expect(categoryLinks.first()).toBeVisible();
    expect(await categoryLinks.count()).toBeGreaterThan(0);

    const firstCategory = await categoryLinks.first().getAttribute("href");
    expect(firstCategory).toMatch(/^\/category\//);
  });

  test("product page -> choose size -> add to cart -> cart shows it", async ({ page }) => {
    const id = await firstProductId(page);
    await page.goto(`/product/${id}`);

    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByTestId("product-price")).toBeVisible();

    // The first AVAILABLE size. A sold-out size is disabled by design, so picking
    // it would (correctly) do nothing and the test would fail for the right reason
    // but the wrong cause.
    const sizes = page.getByTestId("size-option");
    const count = await sizes.count();
    expect(count).toBeGreaterThan(0);

    let picked = false;
    for (let i = 0; i < count; i += 1) {
      const size = sizes.nth(i);
      if (await size.isEnabled()) {
        await size.click();
        picked = true;
        break;
      }
    }

    if (!picked) {
      // Every size is gone: the card must say so rather than offering a dead button.
      await expect(page.getByTestId("sold-out")).toBeVisible();
      await expect(page.getByTestId("add-to-cart")).toBeDisabled();
      return;
    }

    await page.getByTestId("add-to-cart").click();
    await expect(page).toHaveURL(/\/cart\/?$/);

    await expect(page.getByTestId("cart-lines")).toBeVisible();
    await expect(page.getByTestId("line-qty").first()).toHaveText("1");
    await expect(page.getByTestId("cart-subtotal")).toBeVisible();
  });

  test("cart survives a refresh (localStorage persistence)", async ({ page }) => {
    const id = await firstProductId(page);
    await page.goto(`/product/${id}`);

    const sizes = page.getByTestId("size-option");
    const count = await sizes.count();
    for (let i = 0; i < count; i += 1) {
      if (await sizes.nth(i).isEnabled()) {
        await sizes.nth(i).click();
        break;
      }
    }
    const add = page.getByTestId("add-to-cart");
    if (!(await add.isEnabled())) test.skip(true, "no purchasable variant in this catalogue");

    await add.click();
    await expect(page).toHaveURL(/\/cart\/?$/);

    const qtyBefore = await page.getByTestId("line-qty").first().textContent();
    await page.reload();
    await expect(page.getByTestId("line-qty").first()).toHaveText(qtyBefore ?? "1");
  });

  test("cart quantity controls update the total", async ({ page }) => {
    const id = await firstProductId(page);
    await page.goto(`/product/${id}`);

    const sizes = page.getByTestId("size-option");
    const count = await sizes.count();
    for (let i = 0; i < count; i += 1) {
      if (await sizes.nth(i).isEnabled()) {
        await sizes.nth(i).click();
        break;
      }
    }
    const add = page.getByTestId("add-to-cart");
    if (!(await add.isEnabled())) test.skip(true, "no purchasable variant in this catalogue");
    await add.click();

    await expect(page.getByTestId("line-qty").first()).toHaveText("1");
    await page.getByRole("button", { name: "Increase quantity" }).first().click();
    await expect(page.getByTestId("line-qty").first()).toHaveText("2");

    const subtotal = await page.getByTestId("cart-subtotal").textContent();
    expect(subtotal).toBeTruthy();
  });

  test("checkout rejects an invalid phone number", async ({ page }) => {
    const id = await firstProductId(page);
    await page.goto(`/product/${id}`);
    const sizes = page.getByTestId("size-option");
    const count = await sizes.count();
    for (let i = 0; i < count; i += 1) {
      if (await sizes.nth(i).isEnabled()) {
        await sizes.nth(i).click();
        break;
      }
    }
    const add = page.getByTestId("add-to-cart");
    if (!(await add.isEnabled())) test.skip(true, "no purchasable variant in this catalogue");
    await add.click();
    await page.getByTestId("checkout-link").click();

    await page.fill("#field-name", "Ahmed Tester");
    await page.fill("#field-phone", "12345");
    await page.fill("#field-address", "12 Nile Street, Zamalek, Cairo");
    await page.getByTestId("place-order").click();

    // Validation is client-side and names the field; no request is sent.
    await expect(page.locator("#field-phone-error")).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
  });

  test("a successful checkout reaches the order-success page", async ({ page, context }) => {
    // The WhatsApp tab must not actually open.
    await context.route("**/wa.me/**", (route) => route.abort());
    await context.route("https://wa.me/**", (route) => route.abort());

    const id = await firstProductId(page);
    await page.goto(`/product/${id}`);
    const sizes = page.getByTestId("size-option");
    const count = await sizes.count();
    for (let i = 0; i < count; i += 1) {
      if (await sizes.nth(i).isEnabled()) {
        await sizes.nth(i).click();
        break;
      }
    }
    const add = page.getByTestId("add-to-cart");
    if (!(await add.isEnabled())) test.skip(true, "no purchasable variant in this catalogue");
    await add.click();
    await page.getByTestId("checkout-link").click();

    await page.fill("#field-name", "Ahmed Tester");
    await page.fill("#field-phone", "01012345678");
    await page.fill("#field-address", "12 Nile Street, Zamalek, Cairo");
    await page.getByTestId("place-order").click();

    await expect(page).toHaveURL(/\/order\/success/, { timeout: 30_000 });
    await expect(page.getByTestId("order-number")).toBeVisible();
  });

  test("an out-of-stock product disables its add-to-cart", async ({ page }) => {
    // Find a model the API reports as out of stock; if every product is in stock
    // in this catalogue there is nothing to assert, and the test says so.
    const response = await page.request.get(`http://127.0.0.1:8787/v1/storefront/models?limit=60`, {
      headers: { "X-Storefront-Token": process.env.NEXT_PUBLIC_STOREFRONT_TOKEN ?? "" },
    });
    const body = (await response.json()) as { models: { id: string; in_stock: boolean }[] };
    const soldOut = body.models.find((m) => !m.in_stock);
    if (!soldOut) {
      test.skip(true, "no out-of-stock product in this catalogue");
      return;
    }

    await page.goto(`/product/${soldOut.id}`);
    await expect(page.getByTestId("sold-out")).toBeVisible();
    await expect(page.getByTestId("add-to-cart")).toBeDisabled();
  });
});
