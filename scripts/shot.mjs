/**
 * Screenshot + audit harness for the BIGGEST apps (dev-only, not shipped).
 *
 * Uses the Chrome already installed on the machine via Playwright's
 * `channel: "chrome"`, so no browser download is required.
 *
 * Usage:
 *   node scripts/shot.mjs <url> <out.png> [--w=1440] [--h=900] [--full]
 *                                 [--theme=dark] [--dir=ltr] [--reduced]
 *
 * Notes
 *  - Scroll-reveal components start displaced and animate in over 450ms. A
 *    naive "scroll then screenshot" captures them mid-transition, so this
 *    script reveals everything first, waits for the transitions to settle, and
 *    only then captures.
 *  - Exit code 2 signals console errors or horizontal overflow.
 */
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium } from "playwright";

const [, , url, out, ...flags] = process.argv;

if (!url || !out) {
  process.stderr.write("usage: node scripts/shot.mjs <url> <out.png> [flags]\n");
  process.exit(1);
}

const opt = Object.fromEntries(
  flags.map((f) => {
    const [k, v = "true"] = f.replace(/^--/, "").split("=");
    return [k, v];
  }),
);

const width = Number(opt.w ?? 1440);
const height = Number(opt.h ?? 900);
const fullPage = opt.full === "true";
const theme = opt.theme ?? "light";
const dir = opt.dir;
const reduced = opt.reduced === "true";
const wait = Number(opt.wait ?? 1000);
const scale = Number(opt.scale ?? 1);

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: scale,
  reducedMotion: reduced ? "reduce" : "no-preference",
  isMobile: width < 768,
  hasTouch: width < 768,
});
const page = await context.newPage();

const consoleErrors = [];
const failedRequests = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("requestfailed", (req) => {
  const text = req.failure()?.errorText ?? "failed";
  // Next prefetches routes on hover/viewport; a 404 for a route that is not
  // part of this build is noise, not a rendering defect.
  failedRequests.push(`${text} ${req.url()}`);
});
page.on("response", (res) => {
  if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
});

await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });

if (theme !== "light" || dir) {
  await page.evaluate(
    ({ theme, dir }) => {
      document.documentElement.dataset.theme = theme;
      if (dir) {
        document.documentElement.dir = dir;
        document.documentElement.lang = dir === "rtl" ? "ar-EG" : "en";
      }
    },
    { theme, dir },
  );
}

await page.evaluate(() => document.fonts.ready);

if (fullPage) {
  // 1. Walk the page so IntersectionObserver fires for every section.
  await page.evaluate(async () => {
    const step = Math.max(200, window.innerHeight * 0.5);
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
  });
  // 2. Let the 450ms reveal transitions finish while still at the bottom.
  await page.waitForTimeout(1200);
  // 3. Return to the top and settle again before capturing.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
} else {
  await page.waitForTimeout(wait);
}

await mkdir(dirname(out), { recursive: true });
await page.screenshot({ path: out, fullPage });

const metrics = await page.evaluate(() => ({
  title: document.title,
  lang: document.documentElement.lang,
  dir: document.documentElement.dir,
  theme: document.documentElement.dataset.theme ?? "light",
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  hiddenReveals: document.querySelectorAll('[data-reveal="out"]').length,
}));

await browser.close();

const overflow = metrics.scrollWidth > metrics.clientWidth + 1;
process.stdout.write(
  JSON.stringify(
    {
      out,
      viewport: `${width}x${height}`,
      theme: metrics.theme,
      lang: metrics.lang,
      dir: metrics.dir,
      title: metrics.title,
      horizontalOverflow: overflow ? `${metrics.scrollWidth} > ${metrics.clientWidth}` : false,
      unrevealedSections: metrics.hiddenReveals,
      consoleErrors,
      failedRequests: [...new Set(failedRequests)],
    },
    null,
    2,
  ) + "\n",
);

if (consoleErrors.length || overflow) process.exitCode = 2;
