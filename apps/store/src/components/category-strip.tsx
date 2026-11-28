"use client";

import Link from "next/link";
import { ArrowRight, Reveal, Stagger } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";
import { mockCategories } from "@/data/mock-products";

const TONE = {
  ink: "bg-ink-950 text-paper hover:bg-ink-900",
  sand: "bg-sand text-ink-950 hover:bg-sand/85",
  paper: "bg-paper text-ink-950 hover:bg-paper/85",
  line: "bg-ink-800 text-paper hover:bg-ink-800/85",
} as const;

/**
 * CategoryStrip — five departments as full-height type blocks.
 * Each is one link; the count is secondary information, so it sits small.
 */
export function CategoryStrip() {
  const t = useT();
  const { locale } = useLocale();

  return (
    <section
      id="categories"
      aria-labelledby="categories-title"
      className="border-b border-border py-16 lg:py-20"
    >
      <div className="container-page">
        <Reveal className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-caption font-medium uppercase tracking-kicker text-muted">
              {t.store.categoriesKicker}
            </p>
            <h2 id="categories-title" className="mt-2 text-h2 font-semibold text-fg">
              {t.store.categoriesTitle}
            </h2>
          </div>
          <p className="text-caption text-muted">
            {mockCategories.length} {locale === "ar" ? "أقسام" : "departments"}
          </p>
        </Reveal>

        <Stagger className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {mockCategories.map((cat) => (
            <Link
              key={cat.key}
              href={`#${cat.key}`}
              className={`group relative flex aspect-square flex-col justify-between border border-border p-4 transition-colors duration-2 ease-out-quint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${TONE[cat.tone]}`}
            >
              <span className="tnum font-mono text-[10px] uppercase tracking-widest opacity-50">
                {String(cat.count).padStart(2, "0")}
              </span>
              <span>
                <span className="block font-display text-[clamp(1.1rem,2vw,1.6rem)] uppercase leading-none">
                  {locale === "ar" ? cat.nameAr : cat.nameEn}
                </span>
                <span className="mt-2 flex items-center gap-1 text-caption opacity-70">
                  {locale === "ar" ? "تسوّق" : "Shop"}
                  {/* The arrow carries .icon-directional, so the base rule
                      already mirrors it in RTL; only the hover nudge needs the
                      direction-aware variant. */}
                  <ArrowRight className="size-3.5 transition-transform duration-2 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 motion-reduce:transition-none" />
                </span>
              </span>
            </Link>
          ))}
        </Stagger>
      </div>
    </section>
  );
}
