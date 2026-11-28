import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(700);

const out = await page.evaluate(() => {
  const unitSpans = [...document.querySelectorAll("#new-arrivals bdi, #new-arrivals span")]
    .filter((el) => el.children.length === 0 && /[\u0600-\u06FF]/.test(el.textContent ?? ""))
    .slice(0, 6);

  return unitSpans.map((el) => {
    const cs = getComputedStyle(el);
    return {
      text: el.textContent,
      fontFamily: cs.fontFamily,
      direction: cs.direction,
      unicodeBidi: cs.unicodeBidi,
      fontSize: cs.fontSize,
      // What the browser reports for the first Arabic char's advance direction.
      letterSpacing: cs.letterSpacing,
    };
  });
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
