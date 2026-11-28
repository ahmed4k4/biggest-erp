/**
 * Diagnostic: check flex direction of the stats row and the announcement
 * marquee's text direction. Dev-only.
 */
import { chromium } from "playwright";

const url = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(600);

const out = await page.evaluate(() => {
  const stats = document.querySelectorAll("main section .stagger > *");
  const rows = [];
  stats.forEach((el) => {
    const cs = getComputedStyle(el);
    rows.push({
      text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30),
      x: Math.round(el.getBoundingClientRect().left),
      direction: cs.direction,
    });
  });

  const container = document.querySelector("main section .stagger");
  const ccs = container ? getComputedStyle(container) : null;

  const kicker = document.querySelector("main section p");
  const kcs = kicker ? getComputedStyle(kicker) : null;

  const marquee = document.querySelector("[role='marquee'] span");
  const mcs = marquee ? getComputedStyle(marquee) : null;

  return {
    statsContainer: ccs
      ? { direction: ccs.direction, display: ccs.display, flexDirection: ccs.flexDirection }
      : null,
    statPositions: rows,
    kicker: kcs
      ? { dir: kcs.direction, unicodeBidi: kcs.unicodeBidi, text: kicker.textContent?.slice(0, 40) }
      : null,
    marquee: mcs
      ? {
          direction: mcs.direction,
          unicodeBidi: mcs.unicodeBidi,
          text: marquee.textContent?.slice(0, 50),
        }
      : null,
    htmlDir: document.documentElement.dir,
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
