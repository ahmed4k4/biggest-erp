import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/design/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(800);

const out = await page.evaluate(() => {
  const badge = [...document.querySelectorAll("header span")].find((el) =>
    (el.textContent ?? "").includes("RTL"),
  );
  if (!badge) return { found: false };
  const cs = getComputedStyle(badge);
  const inner = badge.querySelector("[dir='ltr']");
  const ics = inner ? getComputedStyle(inner) : null;
  return {
    found: true,
    badgeText: badge.textContent,
    badgeFont: cs.fontFamily,
    badgeDir: cs.direction,
    badgeLetterspacing: cs.letterSpacing,
    badgeTextTransform: cs.textTransform,
    innerText: inner?.textContent,
    innerFont: ics?.fontFamily,
    innerLetterspacing: ics?.letterSpacing,
    innerTextTransform: ics?.textTransform,
    innerDir: ics?.direction,
    // Which font actually renders the glyph?
    fontsUsed: (() => {
      try {
        const fontset = document.fonts;
        const list = [];
        fontset.forEach((f) => {
          if (f.status === "loaded") list.push(f.family + ":" + f.weight);
        });
        return [...new Set(list)].slice(0, 20);
      } catch {
        return [];
      }
    })(),
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
