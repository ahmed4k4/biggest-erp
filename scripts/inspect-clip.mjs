import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(800);

const out = await page.evaluate(() => {
  const card = [...document.querySelectorAll("#new-arrivals article")].find((c) =>
    c.textContent.includes("11,400"),
  );
  if (!card) return { found: false };

  const art = card.querySelector("a > div:first-child");
  const artRect = art.getBoundingClientRect();
  const title = art.querySelector("span[aria-hidden='true']:last-of-type");
  const priceRow = card.querySelector("a > div:last-child > div");

  const b = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      x: Math.round(r.x),
      right: Math.round(r.right),
      w: Math.round(r.width),
      text: (el.textContent || "").trim().slice(0, 26),
      display: cs.display,
      overflow: cs.overflow,
      whiteSpace: cs.whiteSpace,
    };
  };

  return {
    art: { x: Math.round(artRect.x), right: Math.round(artRect.right) },
    title: b(title),
    titleClipped: title ? title.scrollWidth > title.clientWidth + 1 : null,
    titleScrollW: title?.scrollWidth,
    titleClientW: title?.clientWidth,
    priceRow: b(priceRow),
    priceChildren: [...(priceRow?.children ?? [])].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), right: Math.round(r.right), text: el.textContent };
    }),
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
