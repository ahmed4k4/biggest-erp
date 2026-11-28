// Inspect the Arabic currency unit's code points, and how the browser shapes it.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const src = readFileSync("packages/i18n/src/format.ts", "utf8");
const match = src.match(/locale === "ar" \? "([^"]+)" : "EGP"/);
const unit = match?.[1] ?? "(not found)";

const points = [...unit].map(
  (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"),
);

process.stdout.write(`source unit: ${unit}\ncode points: ${points.join(" ")}\n`);

// How does Chrome lay it out inside an LTR and an RTL row?
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.setContent(`
  <div style="font-family: sans-serif; font-size: 24px">
    <div id="ltr" dir="ltr">${unit}</div>
    <div id="rtl" dir="rtl">${unit}</div>
    <div id="inltr" dir="ltr"><span>8,950</span> ${unit}</div>
    <div id="inrtl" dir="rtl"><span>8,950</span> ${unit}</div>
  </div>
`);
const boxes = await page.evaluate(() => {
  const out = {};
  for (const id of ["ltr", "rtl", "inltr", "inrtl"]) {
    const el = document.getElementById(id);
    out[id] = { text: el.textContent, dir: getComputedStyle(el).direction };
  }
  return out;
});
process.stdout.write(JSON.stringify(boxes, null, 2) + "\n");

await page.screenshot({ path: "docs/screenshots/_currency-test.png" });
await browser.close();
