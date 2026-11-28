import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 2 });

// Two spellings side by side, each with an explicit code-point annotation.
const logical = "\u062C.\u0645"; // ج . م   (jeem, dot, meem)
const reversed = "\u0645.\u062C"; // م . ج

await page.setContent(`
<!doctype html><meta charset="utf-8">
<style>
  body{font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;padding:24px;font-size:32px;background:#fff;color:#111}
  .row{margin-bottom:22px}
  .k{font-family:monospace;font-size:12px;color:#777;margin-bottom:4px}
  .p{display:inline-flex;align-items:baseline;gap:8px}
</style>

<div class="row"><div class="k">1. LOGICAL 062C 002E 0645 — plain, dir auto</div>
  <span>8,950 ${logical}</span></div>

<div class="row"><div class="k">2. LOGICAL — inside dir=rtl</div>
  <span dir="rtl">8,950 ${logical}</span></div>

<div class="row"><div class="k">3. REVERSED 0645 002E 062C — plain, dir auto</div>
  <span>8,950 ${reversed}</span></div>

<div class="row"><div class="k">4. Arabic thousands separator U+066B</div>
  <span dir="rtl">\u0668\u066C\u0669\u0665\u0660 ${logical}</span></div>

<div class="row"><div class="k">5. Word form: جنيه</div>
  <span dir="rtl">8,950 \u062C\u0646\u064A\u0647</span></div>
`);

await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(400);
await page.screenshot({ path: "docs/screenshots/_currency-proof.png" });
await browser.close();
