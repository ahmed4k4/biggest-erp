/**
 * Dev-only: find which element actually widens the document, by comparing each
 * element's right edge to the document scroll width.
 * Usage: node scripts/wide.mjs <url> <width>
 */
import { chromium } from "playwright";

const [, , url, widthArg] = process.argv;
const width = Number(widthArg ?? 360);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width, height: 900 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(700);

const out = await page.evaluate(() => {
  const scrollW = document.documentElement.scrollWidth;
  const docW = document.documentElement.clientWidth;
  const hits = [];

  const isClipped = (el) => {
    let n = el.parentElement;
    while (n && n !== document.documentElement) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === "hidden" || ox === "auto" || ox === "scroll" || ox === "clip") return true;
      n = n.parentElement;
    }
    return false;
  };

  document.querySelectorAll("body *").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    if (r.right > docW + 1 && !isClipped(el)) {
      hits.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className).slice(0, 80),
        right: Math.round(r.right),
        w: Math.round(r.width),
        text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40),
      });
    }
  });

  return { docW, scrollW, unclippedOffenders: hits.slice(0, 12) };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
