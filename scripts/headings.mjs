/**
 * Dev-only: verify heading order (no skipped levels) on a page.
 * Usage: node scripts/headings.mjs <url> [url2 ...]
 */
import { chromium } from "playwright";

const urls = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

let failed = false;

for (const url of urls) {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);

  const result = await page.evaluate(() => {
    const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")];
    const levels = headings.map((h) => Number(h.tagName[1]));
    const skips = [];
    let prev = 0;
    for (const level of levels) {
      if (prev && level > prev + 1) skips.push(`${prev} → ${level}`);
      prev = level;
    }
    return {
      h1Count: headings.filter((h) => h.tagName === "H1").length,
      h1Text: headings
        .filter((h) => h.tagName === "H1")
        .map((h) => (h.textContent || "").trim().replace(/\s+/g, " "))
        .slice(0, 2),
      sequence: levels.join(" "),
      skips,
      total: headings.length,
    };
  });

  const ok = result.h1Count === 1 && result.skips.length === 0;
  if (!ok) failed = true;

  process.stdout.write(
    `${ok ? "PASS" : "FAIL"}  ${url}\n` +
      `      h1: ${result.h1Count} — ${JSON.stringify(result.h1Text)}\n` +
      `      levels: ${result.sequence}\n` +
      (result.skips.length ? `      SKIPS: ${result.skips.join(", ")}\n` : ""),
  );
}

await browser.close();
if (failed) process.exitCode = 2;
