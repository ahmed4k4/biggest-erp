/**
 * Diagnostic: report computed styles/visibility for specific selectors.
 * Dev-only.
 */
import { chromium } from "playwright";

const url = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

// Scroll the whole page so IntersectionObserver reveals fire.
await page.evaluate(async () => {
  const step = window.innerHeight * 0.6;
  for (let y = 0; y < document.body.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 150));
  }
});
await page.waitForTimeout(800);

const report = await page.evaluate(() => {
  const out = [];
  const push = (label, el) => {
    if (!el) return out.push({ label, found: false });
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    out.push({
      label,
      found: true,
      text: (el.textContent ?? "").trim().slice(0, 60),
      opacity: cs.opacity,
      color: cs.color,
      bg: cs.backgroundColor,
      display: cs.display,
      visibility: cs.visibility,
      w: Math.round(r.width),
      h: Math.round(r.height),
      reveal: el.getAttribute("data-reveal"),
      revealAncestor: el.closest("[data-reveal]")?.getAttribute("data-reveal") ?? null,
    });
  };

  push(
    "hero primary (a inside #hero-title section)",
    document.querySelector("main section a[href='#new-arrivals']"),
  );
  push(
    "hero primary button el",
    document.querySelector("main section a[href='#new-arrivals']")?.closest("a"),
  );
  push("manifesto h2", document.querySelector("#manifesto-title"));
  push("manifesto p", document.querySelector("#manifesto p"));
  push("manifesto section", document.querySelector("#manifesto"));
  push("rail scroller", document.querySelector("#new-arrivals [role='region']"));
  return out;
});

process.stdout.write(JSON.stringify(report, null, 2) + "\n");
await browser.close();
