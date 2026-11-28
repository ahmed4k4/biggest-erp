import type { Locale } from "./locale";

/**
 * Number & money formatting for the Egyptian market.
 *
 * Two rules drive every decision here:
 *  1. Numerals stay LATIN in both locales. Egyptian retail practice uses 0–9
 *     even in Arabic copy, and it keeps prices, SKUs and quantities visually
 *     LTR inside RTL paragraphs (`-u-nu-latn`).
 *  2. Money always shows the currency explicitly ("ج.م" / "EGP") so a bare
 *     number is never ambiguous on a receipt or a KPI card.
 */

const LOCALE_TAG: Record<Locale, string> = {
  // `-u-nu-latn` forces Western digits; `-u-nu-arab` would give ٢٥٠.
  ar: "ar-EG-u-nu-latn",
  en: "en-EG",
};

export const CURRENCY = "EGP" as const;

/**
 * The Arabic currency.
 *
 * WHY NOT "ج.م"
 * The dotted abbreviation is a bidi trap. A `.` sitting between two strong
 * right-to-left letters (jeem and meem) takes the paragraph direction, so the
 * three characters re-order to visual "م.ج" — in *every* configuration:
 * plain text, `dir="ltr"`, `dir="rtl"`, `<bdi>`, and with either font. That is
 * the Unicode bidi algorithm behaving correctly; the abbreviation is simply
 * ambiguous, which is why it is written as a single word on most Arabic price
 * tags.
 *
 * "جنيه" is unambiguous: one Arabic word, no neutral characters, so it can never
 * be re-ordered. It is also what a cashier says out loud, and what the
driver of the price might never touch. The short label is kept for tight UI
 * (table cells) via `CURRENCY_SHORT`, which uses a non-breaking space instead of
 * a full stop — a space between RTL characters resolves neutrally and does not
 * create a mirrored run inside an LTR price row.
 */
export const AR_EGP = "\u062C\u0646\u064A\u0647"; // جنيه

/** Compact form for dense UI: the same word, shortened to three letters. */
export const AR_EGP_SHORT = "\u062C.\u0645\u200F"; // ج.م + RLM anchor

const numberCache = new Map<string, Intl.NumberFormat>();
const dateCache = new Map<string, Intl.DateTimeFormat>();

/**
 * Format a money amount. Returns the NUMBER and the UNIT separately so callers
 * can lay them out explicitly; `formatCurrency` joins them.
 *
 * The unit is a plain string, not an Intl currency symbol: Intl renders EGP as
 * "E£" (en-EG) or "ج.م.‏" with a trailing RLM (ar-EG) — neither matches the
 * brand, and the trailing mark reorders the string inside RTL text.
 */
export type FormattedMoney = { number: string; unit: string };

export function formatMoney(
  amount: number,
  locale: Locale,
  options: { decimals?: number; compact?: boolean } = {},
): FormattedMoney {
  const { compact = false } = options;
  const decimals = options.decimals ?? (Number.isInteger(amount) && !compact ? 0 : 2);

  const key = `${locale}:${compact}:${decimals}`;
  let fmt = numberCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(LOCALE_TAG[locale], {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      notation: compact ? "compact" : "standard",
      compactDisplay: "short",
    });
    numberCache.set(key, fmt);
  }

  return { number: fmt.format(amount), unit: locale === "ar" ? AR_EGP : "EGP" };
}

export type CurrencyOptions = {
  /** Hide the ".00" on whole pounds. Default: true (retail tags). */
  hideZeroDecimals?: boolean;
  /** Use compact notation — 1.2M / 120K. Default: false. */
  compact?: boolean;
};

/**
 * Money as a single string.
 *
 * English: "EGP 1,250"   Arabic: "1,250 ج.م"
 *
 * NOTE for RTL text: the returned string mixes digits and Arabic letters, and
 * bidi resolution can reorder it. Render it inside an element with the `.num`
 * utility (or `<bdi>`), which isolates the run.
 */
export function formatCurrency(
  amount: number,
  locale: Locale,
  options: CurrencyOptions = {},
): string {
  const { hideZeroDecimals = true, compact = false } = options;
  const decimals = hideZeroDecimals && Number.isInteger(amount) && !compact ? 0 : 2;
  const { number, unit } = formatMoney(amount, locale, { decimals, compact });
  return locale === "ar" ? `${number} ${unit}` : `${unit} ${number}`;
}

/**
 * Format a plain number with grouping, Latin digits in both locales.
 *   formatNumber(12480, "ar") -> "12,480"
 */
export function formatNumber(value: number, locale: Locale): string {
  const key = `${locale}`;
  let fmt = numberCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(LOCALE_TAG[locale]);
    numberCache.set(key, fmt);
  }
  return fmt.format(value);
}

/** Compact number for KPI tiles: 12.4K / 1.2M. */
export function formatCompact(value: number, locale: Locale): string {
  return new Intl.NumberFormat(LOCALE_TAG[locale], {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/**
 * Percentage. `formatPercent(0.128, "en")` -> "12.8%"
 * Pass `signed` to get an explicit "+" for deltas.
 */
export function formatPercent(
  ratio: number,
  locale: Locale,
  options: { signed?: boolean; decimals?: number } = {},
): string {
  const { signed = false, decimals = 1 } = options;
  return new Intl.NumberFormat(LOCALE_TAG[locale], {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(ratio);
}

/**
 * Date in a fixed, unambiguous format (no locale-dependent month names that
 * could reorder day and month). Used on receipts and activity tables.
 */
export function formatDate(
  value: Date | string | number,
  locale: Locale,
  options: { withTime?: boolean } = {},
): string {
  const date = value instanceof Date ? value : new Date(value);
  const { withTime = false } = options;
  const key = `${locale}:${withTime}`;
  let fmt = dateCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(LOCALE_TAG[locale], {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
      calendar: "gregory",
      numberingSystem: "latn",
    });
    dateCache.set(key, fmt);
  }
  return fmt.format(date);
}

/**
 * Arabic-correct pluralisation. Arabic has six plural forms; for UI counts we
 * need zero / one / two / few (3–10) / many (11+).
 *
 *   pluralAr(1, …)  -> one
 *   pluralAr(3, …)  -> "3 قطع"
 *   pluralAr(11, …) -> "11 قطعة"
 */
export function pluralAr(
  count: number,
  forms: { one: string; two: string; few: string; many: string },
): string {
  if (count === 0) return forms.many;
  if (count === 1) return forms.one;
  if (count === 2) return forms.two;
  if (count >= 3 && count <= 10) return `${count} ${forms.few}`;
  return `${count} ${forms.many}`;
}
