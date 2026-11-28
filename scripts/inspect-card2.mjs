import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(700);

const out = await page.evaluate(() => {
  const cards = [...document.querySelectorAll("#new-arrivals article")].slice(0, 3);
  return cards.map((card) => {
    const meta = card.querySelector("a > div:last-child");
    const nameEl = card.querySelector("h3");
    const priceRow = meta?.lastElementChild;
    const priceGroup = priceRow?.lastElementChild;
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), w: Math.round(r.width), right: Math.round(r.right) };
    };
    const cardBox = card.getBoundingClientRect();
    return {
      card: {
        w: Math.round(cardBox.width),
        h: Math.round(cardBox.height),
        right: Math.round(cardBox.right),
      },
      meta: box(meta),
      name: { ...box(nameEl), text: nameEl?.textContent?.slice(0, 24) },
      priceRow: box(priceRow),
      priceRowOverflow: priceRow ? priceRow.scrollWidth > priceRow.clientWidth : null,
      priceGroup: { ...box(priceGroup), scrollW: priceGroup?.scrollWidth },
      priceGroupOverflowsCard: priceGroup
        ? priceGroup.getBoundingClientRect().right > cardBox.right + 1 ||
          priceGroup.getBoundingClientRect().left < cardBox.left - 1
        : null,
      cardHeights: [...document.querySelectorAll("#new-arrivals article")].map((c) =>
        Math.round(c.getBoundingClientRect().height),
      ),
    };
  });
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
