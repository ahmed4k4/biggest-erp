/**
 * Dev-only: screenshot a single element (after triggering scroll reveals).
 * Usage: node scripts/shot-el.mjs <url> <selector> <out.png> [width] [height]
 */
import { chromium } from "playwright";

const [, , url, selector, out, w = "1440", h = "900"] = process.argv;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

await page.evaluate(async () => {
  const step = window.innerHeight * 0.6;
  for (let y = 0; y < document.body.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 150));
  }
  window.scrollTo(0, 0);
});
await page.waitForTimeout(900);

const el = await page.$(selector);
if (!el) {
  process.stderr.write(`selector not found: ${selector}\n`);
  process.exit(1);
}
await el.scrollIntoViewIfNeeded();
await page.waitForTimeout(500);
const box = await el.boundingBox();
await el.screenshot({ path: out });
process.stdout.write(JSON.stringify({ out, box }) + "\n");
await browser.close();
