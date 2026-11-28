import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(700);

const out = await page.evaluate(() => {
  const rail = document.querySelector("#new-arrivals [role=region]");
  const rr = rail.getBoundingClientRect();
  const cs = getComputedStyle(rail);
  const cards = [...rail.querySelectorAll("article")];

  // Geometry of the meta row on card 1 (the one with a compare-at price).
  const card = cards.find((c) => c.querySelector("s, .line-through")) ?? cards[0];
  const meta = card.querySelector("a > div:last-child");
  const nameEl = meta?.querySelector("h3");
  const row = meta?.querySelector("div");
  const catEl = row?.querySelector("p");
  const priceWrap = row?.lastElementChild;

  const b = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      right: Math.round(r.right),
    };
  };

  return {
    rail: { x: Math.round(rr.x), right: Math.round(rr.right), w: Math.round(rr.width) },
    paddingInlineStart: cs.paddingInlineStart,
    paddingInlineEnd: cs.paddingInlineEnd,
    direction: cs.direction,
    firstCard: b(cards[0]),
    lastCard: b(cards[cards.length - 1]),
    viewport: document.documentElement.clientWidth,
    metaRow: b(row),
    name: b(nameEl),
    category: b(catEl),
    priceWrap: b(priceWrap),
    categoryOverlapsPrice:
      catEl && priceWrap
        ? catEl.getBoundingClientRect().right > priceWrap.getBoundingClientRect().left &&
          catEl.getBoundingClientRect().left < priceWrap.getBoundingClientRect().right
        : null,
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
