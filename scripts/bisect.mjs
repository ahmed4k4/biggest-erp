/**
 * Dev-only: binary-search which top-level section causes document overflow.
 * Usage: node scripts/bisect.mjs <url> <width>
 */
import { chromium } from "playwright";

const [, , url, widthArg] = process.argv;
const width = Number(widthArg ?? 360);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width, height: 900 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(600);

const result = await page.evaluate(() => {
  const base = document.documentElement.scrollWidth;
  const sections = [...document.querySelectorAll("main section, header, footer, main > div")];
  const out = [];

  for (const section of sections) {
    const prev = section.style.display;
    section.style.display = "none";
    // Force reflow.
    void document.documentElement.scrollWidth;
    const after = document.documentElement.scrollWidth;
    section.style.display = prev;

    if (after < base) {
      out.push({
        id: section.id || null,
        tag: section.tagName.toLowerCase(),
        cls: String(section.className).slice(0, 60),
        widthWith: base,
        widthWithout: after,
      });
    }
  }
  return { base, culprits: out };
});

process.stdout.write(JSON.stringify(result, null, 2) + "\n");
await browser.close();
