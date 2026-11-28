export {
  LOCALES,
  DEFAULT_LOCALE,
  dir,
  isRtl,
  htmlLang,
  normalizeLocale,
  getDictionary,
  dictionaries,
  ar,
  en,
  type Locale,
  type Dictionary,
} from "./locale";

// Server-safe: importable from Server Components (root layouts).
export { dirAttributes, type HtmlAttributesForLocale } from "./dir-attributes";

export {
  CURRENCY,
  formatCurrency,
  formatMoney,
  formatNumber,
  formatCompact,
  formatPercent,
  formatDate,
  pluralAr,
  type CurrencyOptions,
  type FormattedMoney,
} from "./format";

// Client-only: brings in "use client". Import from Client Components only.
export { DirProvider, useLocale, useT } from "./DirProvider";
