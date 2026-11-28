import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4000/", { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(600);

const out = await page.evaluate(() => {
  const card = document.querySelector("#new-arrivals article");
  if (!card) return { found: false };
  const meta = card.querySelector("a > div:last-child");
  const kids = [...(meta?.children ?? [])].map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      cls: el.className.toString().slice(0, 60),
      x: Math.round(r.x),
      w: Math.round(r.width),
      text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30),
      display: cs.display,
    };
  });

  // The art-block name: does it overflow?
  const art = card.querySelector("a > div:first-child");
  const artName = art?.querySelector("span.absolute.inset-x-3");
  const artBox = art?.getBoundingClientRect();
  const nameBox = artName?.getBoundingClientRect();

  return {
    found: true,
    metaDisplay: meta ? getComputedStyle(meta).display : null,
    metaCols: meta ? getComputedStyle(meta).gridTemplateColumns : null,
    metaDir: meta ? getComputedStyle(meta).direction : null,
    metaChildren: kids,
    artNameOverflow:
      artBox && nameBox ? Math.round(nameBox.width) >= Math.round(artBox.width) : null,
    artNameText: artName?.textContent?.slice(0, 40),
    artNameWidth: nameBox ? Math.round(nameBox.width) : null,
    artWidth: artBox ? Math.round(artBox.width) : null,
    artNameScrollW: artName ? artName.scrollWidth : null,
  };
});

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await browser.close();
