import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 300 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(1200);

const info = await page.evaluate(() => {
  const marquee = document.querySelector("[role=marquee]");
  if (!marquee) return { found: false };
  const track = marquee.firstElementChild;
  const copies = [...track.children];
  const cs = getComputedStyle(track);
  return {
    found: true,
    marqueeH: Math.round(marquee.getBoundingClientRect().height),
    trackW: Math.round(track.getBoundingClientRect().width),
    trackAnimation: cs.animationName,
    trackDuration: cs.animationDuration,
    trackTransform: cs.transform,
    copies: copies.map((c) => {
      const r = c.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        x: Math.round(r.x),
        h: Math.round(r.height),
        text: (c.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60),
        lineHeight: getComputedStyle(c.firstElementChild).lineHeight,
        fontSize: getComputedStyle(c.firstElementChild).fontSize,
      };
    }),
  };
});

process.stdout.write(JSON.stringify(info, null, 2) + "\n");

await page.screenshot({
  path: "docs/screenshots/_marquee.png",
  clip: { x: 0, y: 0, width: 1440, height: 60 },
});
await browser.close();
