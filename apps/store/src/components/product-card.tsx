"use client";

import Link from "next/link";
import { cn } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";
import { Money } from "./money";
import type { DisplayProduct } from "@/lib/display";

const TONE_BG = {
  ink: "bg-ink-950 text-paper",
  sand: "bg-sand text-ink-950",
  paper: "bg-paper text-ink-950",
  line: "bg-ink-800 text-paper",
} as const;

export function ProductCard({ product, index }: { product: DisplayProduct; index: number }) {
  const t = useT();
  const { locale } = useLocale();
  const name = locale === "ar" ? product.nameAr : product.nameEn;
  const category = locale === "ar" ? product.categoryAr : product.categoryEn;
  const note = locale === "ar" ? product.noteAr : product.noteEn;

  return (
    <article className="group relative flex h-full flex-col">
      <Link
        href={`/product/${product.slug}`}
        className="flex h-full flex-col focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        {/* No aria-label.
            The card's accessible name is computed from its visible text. An
            explicit `aria-label` that omits the visible "New" badge, the
            category and the compare-at price fails WCAG 2.5.3
            (label-content-name-mismatch) and hides information from screen
            readers. The product name is a real <h3>, so the link is named by
            it; the price is read from its own <bdi> element. */}
        {/* Art block */}
        <div
          className={cn(
            "relative aspect-4/5 w-full overflow-hidden border border-border",
            TONE_BG[product.tone],
          )}
        >
          <span className="bg-hatch absolute inset-0 opacity-25" aria-hidden="true" />

          {/* Index, top-END (opposite corner from the badge) */}
          <span className="tnum absolute end-3 top-3 font-mono text-[10px] tracking-widest opacity-50">
            {String(index + 1).padStart(2, "0")}
          </span>

          {/* Colour chips, top-start, below the index.
              The hairline is an INSET ring on the swatch itself, not a `ring`
              utility in `currentColor`: the utility ring vanished on dark cards
              and on swatches close to the card tone, leaving hollow circles. */}
          <span className="absolute start-3 top-11 flex items-center gap-1.5" aria-hidden="true">
            {product.colorways.slice(0, 3).map((c) => (
              <span
                key={c.key}
                className="size-3.5 rounded-full"
                style={{
                  backgroundColor: c.hex,
                  // Two rings, not one: an inner white ring separates the swatch
                  // from the card, an outer dark ring separates it from other
                  // swatches. One hairline vanished on ink cards and on sand
                  // swatches, which is why they looked hollow.
                  boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.35), 0 0 0 1px rgb(0 0 0 / 0.45)",
                }}
              />
            ))}
          </span>

          {product.isNew ? (
            // In RTL the reader's eye lands at inline-START (the right edge), so
            // that is where a "new" flag belongs — and it is also the corner
            // that stays visually stable while the rail scrolls. `start-*` maps
            // to right in Arabic and left in English with no direction code.
            <span className="absolute start-3 top-3 bg-acid px-2 py-0.5 font-ar text-[13px] font-semibold leading-5 text-ink-950">
              {t.store.productNew}
            </span>
          ) : null}

          {product.soldOut ? (
            <span className="absolute inset-x-3 top-1/2 -translate-y-1/2 border border-current/40 bg-ink-950/80 py-1.5 text-center text-[12px] font-medium uppercase tracking-label text-paper">
              {t.store.productSoldOut}
            </span>
          ) : null}

          {/* Type-led placeholder: the name IS the image for now.
              `break-words` + `hyphens-none` keeps a long single word
              ("OVERSHIRT") inside the block; without it the line-clamp box
              overflows its own padding and the glyphs are cut by the card edge. */}
          <span
            className="absolute inset-x-3 bottom-3 line-clamp-2 wrap-break-word font-display text-[0.9rem] uppercase leading-[1.05] tracking-[-0.005em] sm:text-[1rem]"
            aria-hidden="true"
          >
            {product.nameEn}
          </span>

          {/* Hover / focus note.
              The note is a child of the art block, which has `overflow-hidden`.
              Revealing it with `translate-y-full` pushed the element OUTSIDE
              that clip rectangle, so its text painted over the meta row of the
              card (the stray "..." artefacts under several cards). Revealing
              with `max-height` keeps the box inside the clip at all times. */}
          <span
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-0 max-h-0 overflow-hidden bg-ink-950 px-3 text-caption leading-relaxed text-paper",
              "transition-[max-height,padding] duration-3 ease-out-quint",
              "group-hover:max-h-24 group-hover:py-2.5",
              "group-focus-within:max-h-24 group-focus-within:py-2.5",
              "motion-reduce:transition-none",
              product.soldOut && "hidden",
            )}
            aria-hidden="true"
          >
            {note}
          </span>
        </div>

        {/* Meta
            Three lines, each with one job: name, category, price. Stacking (not
            a side-by-side row) is deliberate — at 260–290px card widths a
            category label and a price compete for the same line and one of them
            always loses (it collapsed to 14px and rendered as "بدل" clipped to
            "بد"). Stacking gives every value its full width, in both languages,
            at every breakpoint. */}
        {/* Price block.
            `items-start`, not `items-end`: in a column flexbox the cross axis is
            horizontal, and `flex-start` is the INLINE START — the right edge in
            Arabic. `items-end` pushed the price to the left while the name (a
            block, right-aligned by the paragraph) stayed right, so the two
            looked visually disconnected. */}
        <div className="mt-auto flex flex-col gap-0.5 pt-3 pb-0.5">
          <h3 className="truncate text-small font-medium text-fg" title={name}>
            {name}
          </h3>
          <p className="truncate text-caption text-muted">{category}</p>
          {product.soldOut ? (
            <p className="pt-0.5 text-small text-muted">{t.store.productSoldOut}</p>
          ) : (
            <div className="flex flex-col items-start gap-0.5 pt-0.5">
              <Money
                amount={product.price}
                locale={locale}
                className="text-small font-medium text-fg"
              />
              {/* The compare-at price gets its OWN line: on a shared line the
                  strike-through painted across both amounts in RTL and neither
                  was readable. A markdown is secondary, so underneath is right. */}
              {product.compareAtPrice ? (
                <Money
                  amount={product.compareAtPrice}
                  locale={locale}
                  struck
                  className="text-caption"
                />
              ) : null}
            </div>
          )}
        </div>
      </Link>
    </article>
  );
}

/** Skeleton placeholder that reserves the exact card box (no CLS). */
export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="aspect-4/5 w-full animate-shimmer rounded-(--radius-ui) bg-skeleton" />
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 pt-3">
        <div className="min-w-0">
          <div className="h-4 w-3/4 animate-shimmer bg-skeleton" />
          <div className="mt-2 h-3 w-1/3 animate-shimmer bg-skeleton" />
        </div>
        <div className="h-4 w-14 animate-shimmer bg-skeleton" />
      </div>
    </div>
  );
}
