/**
 * Component-level audit (dev-only).
 *
 * The page-level responsive sweep flags every off-screen child of a horizontal
 * scroller (marquee, product rail) as "spilling", which is expected behaviour —
 * those children are *supposed* to be off-screen. This script instead measures
 * the things a user actually experiences:
 *
 *   1. real page overflow (scrollWidth > clientWidth)
 *   2. touch targets < 44px, excluding inline-text links and decorative items
 *   3. contrast of every text node against its computed background (WCAG AA)
 *
 * Usage: node scripts/audit.mjs <url> [width]
 */
import { chromium } from "playwright";

const [, , url, widthArg] = process.argv;
const width = Number(widthArg ?? 1440);

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width, height: 900 } });
const page = await context.newPage();
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

// Reveal everything so off-screen sections are measured too.
await page.evaluate(async () => {
  const step = Math.max(200, window.innerHeight * 0.5);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 100));
  }
  window.scrollTo(0, 0);
});
await page.waitForTimeout(900);

const report = await page.evaluate(() => {
  /* ---------- helpers ---------- */
  const parseColor = (value) => {
    const m = value.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const parts = m[1].split(",").map((p) => parseFloat(p.trim()));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  };

  const relLum = ({ r, g, b }) => {
    const channel = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };

  const contrast = (fg, bg) => {
    const l1 = relLum(fg);
    const l2 = relLum(bg);
    const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
    return (hi + 0.05) / (lo + 0.05);
  };

  // Walk up for the first opaque background.
  const effectiveBg = (el) => {
    let node = el;
    const layers = [];
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      const c = parseColor(cs.backgroundColor);
      if (c && c.a > 0.05) {
        layers.push(c);
        if (c.a >= 0.99) break;
      }
      node = node.parentElement;
    }
    const base = layers.length ? layers[layers.length - 1] : { r: 245, g: 241, b: 232, a: 1 };
    return base;
  };

  /* ---------- 1. page overflow ---------- */
  const docW = document.documentElement.clientWidth;
  const overflow = document.documentElement.scrollWidth > docW + 1;

  /* ---------- 2. touch targets ---------- */
  const small = [];
  document
    .querySelectorAll("a[href], button, input, select, textarea, [role='button'], [role='tab']")
    .forEach((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0) return;
      if (cs.visibility === "hidden" || cs.display === "none") return;
      // WCAG 2.5.8 exempts inline links inside a sentence.
      if (el.tagName === "A" && cs.display === "inline") return;
      // Skip the skip-link while it is visually hidden.
      if (el.className && String(el.className).includes("sr-only")) return;
      // Radix Select renders a hidden native <select> for form submission
      // (aria-hidden, 1×1px). It is not an interactive control for users.
      if (el.tagName === "SELECT" && (r.width <= 1 || r.height <= 1)) return;
      // Visually-hidden form controls (sr-only inputs, hidden radios) are not
      // targets either — their visible proxy carries the size.
      const clip = getComputedStyle(el).clipPath || getComputedStyle(el).clip;
      if (clip && clip !== "auto" && clip !== "none" && r.width <= 1) return;
      if (r.width <= 1 || r.height <= 1) return;
      // Radix's invisible <input type="checkbox"> proxy for a custom Checkbox /
      // Switch is positioned over the visible control; if the parent control is
      // the real target, this proxy is not separately measureable.
      if (
        (el.tagName === "INPUT" || el.tagName === "BUTTON") &&
        el.getAttribute("aria-hidden") === "true"
      ) {
        return;
      }
      if (el.tagName === "INPUT" && (r.width < 18 || r.height < 18) && r.opacity === 0) return;
      if (r.height < 44 - 0.5 || r.width < 44 - 0.5) {
        // Account for an expanded hit area supplied by a ::before pseudo-element
        // (the pattern used by Checkbox / RadioGroup / Switch / Chip-remove).
        // getBoundingClientRect() does not include it, but a finger does.
        const before = getComputedStyle(el, "::before");
        let hitW = r.width;
        let hitH = r.height;
        if (before && before.content !== "none" && before.position === "absolute") {
          const inset = (v) => (v === "auto" ? 0 : parseFloat(v) || 0);
          hitW += Math.abs(inset(before.left)) + Math.abs(inset(before.right));
          hitH += Math.abs(inset(before.top)) + Math.abs(inset(before.bottom));
        }
        if (hitW < 44 - 0.5 || hitH < 44 - 0.5) {
          small.push({
            tag: el.tagName.toLowerCase(),
            text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 26),
            w: Math.round(hitW),
            h: Math.round(hitH),
            cls: String(el.className).slice(0, 48),
          });
        }
      }
    });

  /* ---------- 3. contrast ---------- */
  const fail = [];
  const check = [];
  document
    .querySelectorAll("p, h1, h2, h3, h4, span, a, li, td, th, label, button, code, legend")
    .forEach((el) => {
      // Only leaf-ish text nodes.
      const text = (el.textContent || "").trim();
      if (!text) return;
      if ([...el.children].some((c) => (c.textContent || "").trim())) return;

      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0) return;
      if (cs.visibility === "hidden" || cs.opacity === "0") return;
      if (el.closest(".sr-only")) return;

      const fg = parseColor(cs.color);
      if (!fg || fg.a < 0.05) return;

      // Blend translucent text over its background.
      const bg = effectiveBg(el);
      const alpha = fg.a;
      const blended = {
        r: fg.r * alpha + bg.r * (1 - alpha),
        g: fg.g * alpha + bg.g * (1 - alpha),
        b: fg.b * alpha + bg.b * (1 - alpha),
        a: 1,
      };

      const ratio = contrast(blended, bg);
      const px = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = px >= 24 || (px >= 18.66 && bold);
      const required = large ? 3 : 4.5;

      const entry = {
        text: text.slice(0, 30),
        ratio: Math.round(ratio * 100) / 100,
        required,
        px: Math.round(px * 10) / 10,
        color: cs.color,
      };
      if (ratio < required) fail.push(entry);
      else check.push(entry);
    });

  return {
    docW,
    overflow,
    smallCount: small.length,
    small: small.slice(0, 10),
    checked: check.length + fail.length,
    passCount: check.length,
    failCount: fail.length,
    fail: fail.slice(0, 14),
  };
});

process.stdout.write(`\n${url} @ ${width}px\n`);
process.stdout.write(`  overflow:      ${report.overflow}\n`);
process.stdout.write(`  small targets: ${report.smallCount}\n`);
process.stdout.write(`  contrast:      ${report.passCount}/${report.checked} pass (AA)\n`);
if (report.small.length)
  process.stdout.write(`  small: ${JSON.stringify(report.small, null, 2)}\n`);
if (report.fail.length) process.stdout.write(`  FAIL: ${JSON.stringify(report.fail, null, 2)}\n`);

await browser.close();
if (report.overflow || report.failCount > 0) process.exitCode = 2;
