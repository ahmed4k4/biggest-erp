/**
 * Server-safe helpers.
 *
 * These are imported by Server Components (root layouts), so this module must
 * never be marked "use client" and must not import anything that is. Anything
 * here is pure: no React, no DOM.
 */
import { dir, htmlLang, type Locale } from "./locale";

export type HtmlAttributesForLocale = {
  lang: string;
  dir: "rtl" | "ltr";
  "data-locale": Locale;
};

/**
 * The `<html>` attributes for a locale.
 *
 * Used by every root layout:
 *   const a = dirAttributes(DEFAULT_LOCALE);
 *   <html lang={a.lang} dir={a.dir} data-locale={a["data-locale"]}>
 */
export function dirAttributes(locale: Locale): HtmlAttributesForLocale {
  return { lang: htmlLang(locale), dir: dir(locale), "data-locale": locale };
}
