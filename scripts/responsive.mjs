/**
 * Responsive matrix check (dev-only).
 *
 * Loads each route at the four required widths and reports:
 *   - horizontal overflow (the single most common responsive defect)
 *   - elements wider than the viewport
 *   - touch targets below 44px (WCAG 2.5.8) — interactive elements only
 *   - console errors
 *
 * Usage: node scripts/responsive.mjs
 */
import { chromium } from "playwright";

const ROUTES = [
  { name: "store", url: "http://localhost:4000/" },
  { name: "design", url: "http://localhost:4000/design/" },
  { name: "admin", url: "http://localhost:4001/" },
  { name: "login", url: "http://localhost:4001/login/" },
];

const WIDTHS = [360, 768, 1024, 1440];

const browser = await chromium.launch({ channel: "chrome" });
const results = [];

for (const route of ROUTES) {
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width < 768,
      hasTouch: width < 768,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    await page.goto(route.url, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);

    const report = await page.evaluate(() => {
      const docW = document.documentElement.clientWidth;

      // Elements that spill past the viewport.
      const overflowing = [];
      document.querySelectorAll("body *").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        if (r.right > docW + 1 || r.left < -1) {
          const cs = getComputedStyle(el);
          // Ignore intentionally clipped scroll containers and their children.
          if (cs.position === "fixed" || cs.position === "absolute") {
            const parent = el.parentElement;
            if (parent && /hidden|auto|scroll/.test(getComputedStyle(parent).overflowX)) return;
          }
          overflowing.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className || "").toString().slice(0, 60),
            left: Math.round(r.left),
            right: Math.round(r.right),
          });
        }
      });

      // Small touch targets: interactive elements only, and only those that are
      // actually visible (a hidden mobile nav is not a defect).
      const small = [];
      document
        .querySelectorAll("a[href], button, input, select, textarea, [role='button'], [role='tab']")
        .forEach((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (r.width === 0 || r.height === 0 || cs.visibility === "hidden") return;
          if (cs.display === "none") return;
          // Inline text links inside a paragraph are exempt from 2.5.8.
          if (el.tagName === "A" && cs.display === "inline") return;
          if (r.height < 44 || r.width < 44) {
            small.push({
              tag: el.tagName.toLowerCase(),
              text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 28),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        });

      return {
        docW,
        scrollW: document.documentElement.scrollWidth,
        overflow: document.documentElement.scrollWidth > docW + 1,
        overflowing: overflowing.slice(0, 6),
        smallTargets: small.slice(0, 8),
        smallCount: small.length,
      };
    });

    results.push({ route: route.name, width, ...report, errors });
    await context.close();
  }
}

await browser.close();

// Compact table output.
const lines = [];
lines.push("route   width  overflow  spill  smallTargets  consoleErrors");
for (const r of results) {
  lines.push(
    `${r.route.padEnd(7)} ${String(r.width).padEnd(6)} ${String(r.overflow).padEnd(9)} ${String(
      r.overflowing.length,
    ).padEnd(6)} ${String(r.smallCount).padEnd(13)} ${r.errors.length}`,
  );
}
process.stdout.write(lines.join("\n") + "\n\n");

const problems = results.filter((r) => r.overflow || r.smallCount > 0 || r.errors.length > 0);
if (problems.length) {
  process.stdout.write("DETAIL\n");
  for (const p of problems) {
    process.stdout.write(`\n${p.route} @ ${p.width}\n`);
    if (p.overflowing.length) process.stdout.write(`  spill: ${JSON.stringify(p.overflowing)}\n`);
    if (p.smallTargets.length) process.stdout.write(`  small: ${JSON.stringify(p.smallTargets)}\n`);
    if (p.errors.length) process.stdout.write(`  errors: ${JSON.stringify(p.errors)}\n`);
  }
  process.exitCode = 2;
} else {
  process.stdout.write("All routes clean at 360 / 768 / 1024 / 1440.\n");
}
