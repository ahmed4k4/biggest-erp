import { cn } from "../lib/cn";

export type WordmarkProps = {
  /** Visual size of the wordmark block. */
  size?: "sm" | "md" | "lg" | "xl";
  /** Colour treatment: light text on dark, or the inverse. */
  tone?: "light" | "dark" | "current";
  /** Show the bull-horn monogram above the wordmark. */
  withMark?: boolean;
  /** Show "FASHION COLLECTION MEN'S WEAR" under the wordmark. */
  withTagline?: boolean;
  /** Localised tagline override (Arabic). */
  tagline?: string;
  className?: string;
};

const SIZE = {
  sm: { word: "text-xl", tag: "text-[6px] tracking-[0.34em]", mark: "size-3" },
  md: { word: "text-3xl", tag: "text-[8px] tracking-[0.36em]", mark: "size-4" },
  lg: { word: "text-5xl", tag: "text-[10px] tracking-[0.4em]", mark: "size-6" },
  xl: { word: "text-7xl", tag: "text-xs tracking-[0.44em]", mark: "size-9" },
} as const;

/**
 * Brand wordmark — the logo as type, so it stays crisp at any size and needs
 * no image request (LCP stays on the hero).
 *
 * The reference mark is white-on-black: a bull-horn "V" monogram, the heavy
 * condensed "BIGGEST" wordmark, and the men's-wear strapline. `brand/logo.png`
 * is the supplied raster version; this component is the vector source of truth.
 */
export function Wordmark({
  size = "md",
  tone = "current",
  withMark = true,
  withTagline = true,
  tagline = "FASHION COLLECTION MEN'S WEAR",
  className,
}: WordmarkProps) {
  const s = SIZE[size];

  return (
    <span
      className={cn(
        // `items-*` is intentionally NOT set here: the wordmark is a flex column
        // and callers decide the alignment (store header uses start, hero uses
        // centre). Hardcoding `items-center` meant a caller's `items-start`
        // silently lost the conflict resolution and the strapline stayed
        // centred under a left-aligned wordmark.
        "inline-flex select-none flex-col text-start leading-none",
        tone === "light" && "text-paper",
        tone === "dark" && "text-ink-950",
        className,
      )}
    >
      {withMark ? (
        <svg
          viewBox="0 0 48 24"
          className={cn(s.mark, "mb-1")}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2 2c0 10 6 17 14 17S30 12 30 2" transform="translate(8 0)" />
          <path d="M10 2 15 5M38 2l-5 3" />
        </svg>
      ) : null}

      <span
        className={cn("font-display uppercase leading-[0.82] tracking-[-0.02em]", s.word)}
        style={{ fontStretch: "condensed" }}
      >
        BIGGEST
      </span>

      {withTagline ? (
        <span className={cn("mt-1.5 font-sans uppercase", s.tag)} aria-hidden="true">
          {tagline}
        </span>
      ) : null}
      <span className="sr-only">BIGGEST — {tagline}</span>
    </span>
  );
}
