/**
 * Dev-only: find the widest elements causing horizontal overflow.
 * Usage: node scripts/spill.mjs <url> <width>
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
  const docW = document.documentElement.clientWidth;
  const offenders = [];

  const walk = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width > docW + 1) {
      const cs = getComputedStyle(el);
      offenders.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className).slice(0, 90),
        w: Math.round(r.width),
        overflowX: cs.overflowX,
        text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40),
        depth: (() => {
          let d = 0;
          let n = el;
          while (n.parentElement) {
            d += 1;
            n = n.parentElement;
          }
          return d;
        })(),
      });
    }
    [...el.children].forEach(walk);
  };
  walk(document.body);

  // Deepest-first: the innermost culprit is the useful one.
  offenders.sort((a, b) => b.depth - a.depth);
  return { docW, scrollW: document.documentElement.scrollWidth, offenders: offenders.slice(0, 12) };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
