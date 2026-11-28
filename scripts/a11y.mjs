/**
 * Dev-only: dump the accessibility name of key landmarks so we can prove what a
 * screen reader is actually told, rather than inferring it from textContent.
 * Usage: node scripts/a11y.mjs <url>
 */
import { chromium } from "playwright";

const url = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(600);

const snapshot = await page.accessibility.snapshot({ interestingOnly: true });

const find = (node, roles, out = []) => {
  if (!node) return out;
  if (roles.includes(node.role)) out.push({ role: node.role, name: node.name });
  for (const child of node.children ?? []) find(child, roles, out);
  return out;
};

const report = find(snapshot, [
  "heading",
  "link",
  "button",
  "region",
  "banner",
  "navigation",
  "main",
]);

process.stdout.write(
  JSON.stringify(
    {
      headings: report.filter((r) => r.role === "heading").slice(0, 12),
      unlabelledLinks: report.filter((r) => r.role === "link" && !r.name).slice(0, 10),
      unlabelledButtons: report.filter((r) => r.role === "button" && !r.name).slice(0, 10),
      landmarks: report.filter((r) => ["banner", "navigation", "main", "region"].includes(r.role)),
    },
    null,
    2,
  ) + "\n",
);

await browser.close();
