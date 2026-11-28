/**
 * <Money> — one price, rendered correctly in Arabic and English.
 *
 * ── The problem, reproduced ──────────────────────────────────────────────────
 * Arabic prices rendered wrong in several different ways before this component
 * settled. Each failure came from a different assumption, and all of them are
 * worth recording because they are easy to reintroduce:
 *
 *   1. `"8,950 ج.م"` as one text node in an RTL paragraph → `م.ج 8,950`
 *   2. `<bdi dir="ltr">` around the whole token            → `ج.م 8,950`
 *   3. `dir="rtl"` on the unit inside an LTR row          → `8,950 م.ج`
 *   4. unit inheriting the Latin UI font                   → `8,950 م.ج` again
 *
 * ── Root causes ─────────────────────────────────────────────────────────────
 * (a) **The dotted abbreviation is a bidi trap.** A `.` between two strong
 *     right-to-left letters takes the paragraph direction, so `ج.م` re-orders to
 *     visual `م.ج` in every configuration. That is the Unicode bidi algorithm
 *     working correctly — the abbreviation is genuinely ambiguous. Arabic price
 *     tags write it as the word **جنيه** for exactly this reason, and so do we.
 * (b) **The Latin font was painting Arabic.** Inter Tight has no Arabic glyphs,
 *     so Chrome substituted a fallback face that re-ordered the run. The UI
 *     stack now lists the Arabic family first, and the unit names `font-ar`
 *     explicitly.
 *
 * ── The layout rule ─────────────────────────────────────────────────────────
 * Digits and unit are separate boxes in a `direction: rtl` row (Arabic) or
 * `ltr` row (English). Flex order follows `direction`, so the digits start at
 * the inline-start and the unit follows — `1,250 جنيه` in Arabic, `EGP 1,250`
 * in English. Everything is inline `style`, because Tailwind class merging
 * silently collapsed the gap and the strike-through in earlier attempts.
 *
 * ── Accessibility ───────────────────────────────────────────────────────────
 * The visual token is `aria-hidden` and the wrapper carries `aria-label`, so a
 * screen reader hears "8,950 جنيه" once — not the number twice, and not
 * "jim meem" spelled out letter by letter.
 */
import type { CSSProperties } from "react";
import { formatMoney, type Locale } from "@biggest/i18n";

export type MoneyProps = {
  amount: number;
  locale: Locale;
  className?: string;
  /** Strike-through + muted, for the "was" price next to a markdown. */
  struck?: boolean;
  /** Show the unit (default true). */
  unit?: boolean;
  /** Force decimals (receipts). */
  decimals?: number;
};

const STRIKE: CSSProperties = {
  textDecoration: "line-through",
  textDecorationThickness: "1px",
  color: "var(--text-faint)",
};

const SPOKEN: Record<Locale, string> = {
  ar: "جنيه",
  en: "Egyptian pounds",
};

export function Money({
  amount,
  locale,
  className,
  struck = false,
  unit = true,
  decimals,
}: MoneyProps) {
  const { number, unit: unitLabel } = formatMoney(amount, locale, {
    ...(decimals !== undefined ? { decimals } : {}),
  });

  const spoken = `${number} ${SPOKEN[locale]}${
    struck ? (locale === "ar" ? " — السعر السابق" : " — previous price") : ""
  }`;

  const row: CSSProperties = {
    direction: locale === "ar" ? "rtl" : "ltr",
    display: "inline-flex",
    alignItems: "baseline",
    gap: "0.28em",
    whiteSpace: "nowrap",
    width: "fit-content",
    maxWidth: "100%",
    ...(struck ? STRIKE : {}),
  };

  return (
    <span className={className} aria-label={spoken} style={{ display: "inline-flex" }}>
      <span aria-hidden="true" style={row}>
        <span className="tnum" dir="ltr">
          {number}
        </span>
        {unit ? (
          <span className={locale === "ar" ? "font-ar" : undefined}>{unitLabel}</span>
        ) : null}
      </span>
    </span>
  );
}
