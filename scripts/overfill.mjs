import { chromium } from "playwright";

const [, , url, widthArg] = process.argv;
const width = Number(widthArg ?? 360);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width, height: 900 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(600);

const out = await page.evaluate(() => {
  const docW = document.documentElement.clientWidth;
  const hits = [];

  // Any element whose *own* content is wider than the viewport, reported with
  // its scrollWidth so we can tell "box too wide" from "content overflows box".
  document.querySelectorAll("body *").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    if (el.scrollWidth > docW + 1 && r.width <= docW + 1) {
      hits.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className).slice(0, 70),
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
        text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 36),
      });
    }
  });

  return { docW, hits: hits.slice(0, 10) };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
