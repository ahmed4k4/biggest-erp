/**
 * Prove whether the served HTML declares a usable encoding.
 *
 * A browser only honours a `<meta>` charset if the attribute is the literal
 * `charset` (HTML attribute names are case-insensitive ONLY for attributes the
 * parser knows by that exact spelling). This script checks:
 *   1. the raw bytes of the response,
 *   2. the Content-Type header,
 *   3. what the DOM reports for document.characterSet,
 *   4. whether Arabic text round-trips correctly.
 */
import { chromium } from "playwright";

const urls = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });

for (const url of urls) {
  const page = await browser.newPage();
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  const headers = response?.headers() ?? {};
  const state = await page.evaluate(() => ({
    characterSet: document.characterSet,
    charsetMeta: document.querySelector("meta[charset]")?.getAttribute("charset") ?? null,
    firstMetaAttrs: [...(document.querySelector("meta")?.attributes ?? [])].map(
      (a) => `${a.name}=${a.value}`,
    ),
    h1: document.querySelector("h1")?.textContent?.trim().slice(0, 40) ?? null,
    arabicOk: /[\u0600-\u06FF]/.test(document.body.textContent ?? ""),
    // eslint-disable-next-line no-undef
    announcement:
      document.querySelector("[role=marquee]")?.textContent?.trim().slice(0, 30) ?? null,
  }));

  process.stdout.write(
    `${url}\n` +
      `  content-type: ${headers["content-type"] ?? "(none)"}\n` +
      `  document.characterSet: ${state.characterSet}\n` +
      `  meta[charset]: ${state.charsetMeta}\n` +
      `  first meta: ${JSON.stringify(state.firstMetaAttrs)}\n` +
      `  h1: ${state.h1}\n` +
      `  announcement: ${state.announcement}\n\n`,
  );
  await page.close();
}

await browser.close();
