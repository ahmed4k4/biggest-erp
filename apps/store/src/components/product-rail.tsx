"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, IconButton, Reveal } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";
import { getCategories, getModels, type Category, type ProductSummary } from "@/lib/api";
import { toDisplayProduct } from "@/lib/adapt";
import type { DisplayProduct } from "@/lib/display";
import { ProductCard } from "./product-card";

/**
 * Distance scrolled and maximum scroll distance for a horizontal scroller,
 * normalised so it behaves identically in LTR and RTL.
 *
 * RTL horizontal scrolling has no single historical convention:
 *  - Chrome/Firefox (modern): scrollLeft runs from 0 (start = right edge) to
 *    -(scrollWidth - clientWidth).
 *  - Safari/legacy: 0 → +(scrollWidth - clientWidth).
 * Taking the absolute value of `scrollLeft` handles both, which is why naive
 * `Math.abs(scrollLeft)` looks right — but it silently breaks the *initial*
 * state when the rail has padding (padding-inline-start gives a small non-zero
 * negative offset at rest). We therefore treat anything within 2px of zero as
 * "at start", and clamp the reported position into [0, max].
 */
function scrollMetrics(el: HTMLElement): { pos: number; max: number } {
  const max = Math.max(0, el.scrollWidth - el.clientWidth);
  const raw = Math.abs(el.scrollLeft);
  return { pos: Math.min(max, raw), max };
}

/**
 * ProductRail — horizontal scroll with real overflow controls.
 *
 * Why not a carousel library: this needs no autoplay, no dots and no
 * snap-magic — just a scroller that keyboard and screen-reader users can
 * traverse (Tab moves through the cards). The arrow buttons are a convenience
 * on top of native scrolling, so the region works perfectly with them hidden.
 *
 * The scroll area is a labelled `region` + `tabIndex=0`, which is what makes it
 * operable with arrow keys on desktop (WCAG 2.1.1).
 */
export function ProductRail({ initialProducts }: { initialProducts: ProductSummary[] }) {
  const t = useT();
  const { locale } = useLocale();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [models, setModels] = useState<ProductSummary[]>(initialProducts);
  const [categories, setCategories] = useState<Category[]>([]);

  // Build-time products paint immediately; the island then refreshes them so stock
  // and prices are current on a page that was rendered hours ago at build time.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([getModels({ limit: 8 }), getCategories()])
      .then(([page, cats]) => {
        if (cancelled) return;
        setModels(page.models);
        setCategories(cats);
      })
      .catch(() => {
        /* keep the build-time list rather than emptying the rail */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const products = useMemo<DisplayProduct[]>(() => {
    return models.map((m) => toDisplayProduct(m, categories.find((c) => c.id === m.category_id)));
  }, [models, categories]);

  function updateEdges() {
    const el = scrollerRef.current;
    if (!el) return;
    const { pos, max } = scrollMetrics(el);
    setAtStart(pos <= 2);
    setAtEnd(pos >= max - 2);
  }

  // Measure once after layout: the rail is usually clipped on first paint, so
  // the "next" arrow must already be enabled without any user interaction.
  useEffect(() => {
    updateEdges();
    const el = scrollerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function scrollByDirection(direction: 1 | -1) {
    const el = scrollerRef.current;
    if (!el) return;
    const amount = Math.min(el.clientWidth * 0.8, 420);
    // `direction` is expressed in READING order (1 = towards the next item),
    // so the sign is flipped for RTL instead of leaking RTL maths into callers.
    const rtl = getComputedStyle(el).direction === "rtl";
    el.scrollBy({ left: direction * amount * (rtl ? -1 : 1), behavior: "smooth" });
  }

  return (
    <section id="new-arrivals" aria-labelledby="rail-title" className="py-16 lg:py-24">
      <div className="container-page">
        <Reveal>
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-caption font-medium uppercase tracking-kicker text-muted">
                {t.store.railKicker}
              </p>
              <h2 id="rail-title" className="mt-2 text-h2 font-semibold text-fg">
                {t.store.railTitle}
              </h2>
              <p className="mt-1 text-small text-muted">{t.store.railNote}</p>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden text-caption text-muted sm:block">{t.store.railViewAll}</span>
              {/* Icon choice: the preset mirrors anything with
                  .icon-directional, so a ChevronLeft points RIGHT in RTL. The
                  action that scrolls toward the START (previous products) is
                  therefore drawn with ChevronLeft in LTR and must stay that way
                  in RTL — the CSS does the flipping, not this file. */}
              <IconButton
                label={t.common.previous}
                variant="outline"
                onClick={() => scrollByDirection(-1)}
                disabled={atStart}
              >
                <ChevronLeft className="size-4" />
              </IconButton>
              <IconButton
                label={t.common.next}
                variant="outline"
                onClick={() => scrollByDirection(1)}
                disabled={atEnd}
              >
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
          </div>
        </Reveal>
      </div>

      {/* Full-bleed scroller with a real gutter.

          Two things had to line up here:
          1. `ps-*` on a scroll container is unreliable in RTL (Chrome reports a
             negative scrollLeft at rest), so the gutter is a flex item instead.
          2. With `snap-mandatory`, the browser snaps card 1's start edge to the
             CONTAINER's start edge, which scrolls the spacer out of view and
             leaves the first card flush against the viewport. `scroll-ps-*`
             tells the snap algorithm to respect the gutter, which is exactly
             what scroll-padding exists for. */}
      <div
        ref={scrollerRef}
        role="region"
        aria-label={`${t.store.railTitle} — ${products.length} ${locale === "ar" ? "قطعة" : "pieces"}`}
        tabIndex={0}
        onScroll={updateEdges}
        className="no-scrollbar mx-auto flex w-full max-w-(--page-max) snap-x snap-mandatory scroll-ps-(--page-gutter) scroll-pe-(--page-gutter) gap-4 overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:scroll-ps-12 lg:scroll-pe-12"
      >
        <div aria-hidden="true" className="w-(--page-gutter) shrink-0 lg:w-12" />
        {products.map((product, index) => (
          <div
            key={product.id}
            className="w-[70vw] shrink-0 snap-start sm:w-[44vw] md:w-[30vw] lg:w-[22%] xl:w-[21.5%]"
          >
            <ProductCard product={product} index={index} />
          </div>
        ))}
        <div aria-hidden="true" className="w-(--page-gutter) shrink-0 lg:w-12" />
      </div>
    </section>
  );
}
