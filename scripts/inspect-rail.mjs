import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(900);

const out = await page.evaluate(() => {
  const rail = document.querySelector("#new-arrivals [role='region']");
  if (!rail) return { found: false };
  const firstCard = rail.querySelector("article");
  const railRect = rail.getBoundingClientRect();
  const cardRect = firstCard?.getBoundingClientRect();
  return {
    dir: getComputedStyle(rail).direction,
    scrollLeft: rail.scrollLeft,
    scrollWidth: rail.scrollWidth,
    clientWidth: rail.clientWidth,
    maxScroll: rail.scrollWidth - rail.clientWidth,
    paddingInlineStart: getComputedStyle(rail).paddingInlineStart,
    railX: Math.round(railRect.x),
    firstCardX: cardRect ? Math.round(cardRect.x) : null,
    firstCardRight: cardRect ? Math.round(cardRect.right) : null,
    cardCount: rail.querySelectorAll("article").length,
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
