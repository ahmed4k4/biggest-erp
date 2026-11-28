import { chromium } from "playwright";

const U = "\u062C.\u0645"; // logical: jeem . meem

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 900, height: 400 }, deviceScaleFactor: 2 });

await page.setContent(`
<!doctype html>
<meta charset="utf-8">
<style>
  body { font-family: 'Segoe UI', Tahoma, sans-serif; background:#fff; padding:20px; font-size:28px; }
  .case { margin: 0 0 18px; }
  .label { font-size: 11px; color: #666; font-family: monospace; }
  .box { display:inline-flex; align-items:baseline; gap:0.28em; }
</style>

<div class="case">
  <div class="label">A: plain span, no dir</div>
  <span class="box"><span>8,950</span><span>${U}</span></span>
</div>

<div class="case">
  <div class="label">B: row dir=rtl</div>
  <span class="box" style="direction:rtl"><span dir="ltr">8,950</span><span>${U}</span></span>
</div>

<div class="case">
  <div class="label">C: row dir=ltr</div>
  <span class="box" style="direction:ltr"><span dir="ltr">8,950</span><span>${U}</span></span>
</div>

<div class="case">
  <div class="label">D: unit dir=rtl</div>
  <span class="box" style="direction:ltr"><span dir="ltr">8,950</span><span dir="rtl">${U}</span></span>
</div>

<div class="case">
  <div class="label">E: unit as one string with digits</div>
  <span>8,950 ${U}</span>
</div>

<div class="case">
  <div class="label">F: RLM around unit</div>
  <span class="box" style="direction:ltr"><span dir="ltr">8,950</span><span>\u200F${U}\u200F</span></span>
</div>
`);

await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "docs/screenshots/_currency-matrix.png" });
await browser.close();
