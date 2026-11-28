/**
 * Dev-only: report computed styles for a selector, walking up the tree so a
 * hidden ancestor is easy to spot.
 */
import { chromium } from "playwright";

const [, , url, selector] = process.argv;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

await page.evaluate(async () => {
  const step = window.innerHeight * 0.6;
  for (let y = 0; y < document.body.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 150));
  }
});
await page.waitForTimeout(800);

const out = await page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { found: false };
  const chain = [];
  let node = el;
  while (node && node !== document.documentElement) {
    const cs = getComputedStyle(node);
    chain.push({
      tag: node.tagName.toLowerCase(),
      cls: (node.className || "").toString().slice(0, 90),
      opacity: cs.opacity,
      color: cs.color,
      bg: cs.backgroundColor,
      display: cs.display,
      visibility: cs.visibility,
      transform: cs.transform,
      transition: cs.transitionProperty,
      delay: cs.transitionDelay,
      reveal: node.getAttribute?.("data-reveal") ?? null,
      height: Math.round(node.getBoundingClientRect().height),
      text: (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 45),
    });
    node = node.parentElement;
  }
  return { found: true, chain };
}, selector);

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
