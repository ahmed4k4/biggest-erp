import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(700);

const out = await page.evaluate(() => {
  const card = [...document.querySelectorAll("#new-arrivals article")].find((c) =>
    c.textContent.includes("11,400"),
  );
  if (!card) return { found: false };
  const cardR = card.getBoundingClientRect();

  const b = (el, label) => {
    if (!el) return { label, missing: true };
    const r = el.getBoundingClientRect();
    return {
      label,
      x: Math.round(r.x),
      right: Math.round(r.right),
      w: Math.round(r.width),
      text: (el.textContent || "").trim().slice(0, 22),
    };
  };

  const name = card.querySelector("h3");
  const cat = card.querySelector("a > div:last-child > p");
  const priceWrap = card.querySelector("a > div:last-child > div");
  const prices = [...(priceWrap?.children ?? [])].map((el, i) => b(el, `price${i}`));

  return {
    card: { x: Math.round(cardR.x), right: Math.round(cardR.right), w: Math.round(cardR.width) },
    name: b(name, "name"),
    category: b(cat, "category"),
    priceWrap: b(priceWrap, "priceWrap"),
    priceWrapAlign: priceWrap ? getComputedStyle(priceWrap).alignItems : null,
    priceWrapDir: priceWrap ? getComputedStyle(priceWrap).direction : null,
    prices,
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
