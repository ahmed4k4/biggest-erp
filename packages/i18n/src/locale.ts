import { ar } from "./dictionaries/ar";
import { en, type Dictionary } from "./dictionaries/en";

export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ar";

export const dictionaries: Record<Locale, Dictionary> = { ar, en };

/** Reading direction for a locale. Arabic is the brand default. */
export function dir(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

/** True when the locale reads right-to-left. */
export function isRtl(locale: Locale): boolean {
  return dir(locale) === "rtl";
}

/**
 * The `<html lang>` value for a locale. Arabic ships as `ar-EG` because the
 * brand is Egyptian; `en` stays bare so British/American spellcheck doesn't
 * fight over "colour".
 */
export function htmlLang(locale: Locale): string {
  return locale === "ar" ? "ar-EG" : "en";
}

/** Narrow an unknown value (URL param, cookie, storage) to a supported locale. */
export function normalizeLocale(value: string | null | undefined): Locale {
  if (!value) return DEFAULT_LOCALE;
  const base = value.toLowerCase().split("-")[0];
  return (LOCALES as readonly string[]).includes(base ?? "") ? (base as Locale) : DEFAULT_LOCALE;
}

/** Look up a dictionary by locale. */
export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

export type { Dictionary };
export { ar, en };
