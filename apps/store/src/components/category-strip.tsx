"use client";

import Link from "next/link";
import { ArrowRight, Reveal, Stagger } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";
import type { Category } from "@/lib/api";

const TONES = [
  "bg-ink-950 text-paper hover:bg-ink-900",
  "bg-sand text-ink-950 hover:bg-sand/85",
  "bg-paper text-ink-950 hover:bg-paper/85",
  "bg-ink-800 text-paper hover:bg-ink-800/85",
] as const;

/**
 * CategoryStrip — the departments as full-height type blocks.
 *
 * The list comes from the API, so a tenant with three departments shows three and a
 * tenant with six shows six; the tone is assigned by position so the strip stays
 * visually rhythmic without a hand-maintained colour map per category key.
 *
 * The count is the number of live models the API reports, not a hard-coded number —
 * a department that sells out drops its count to zero and the server already omits
 * it from the list entirely.
 */
export function CategoryStrip({ categories }: { categories: Category[] }) {
  const t = useT();
  const { locale } = useLocale();

  if (categories.length === 0) return null;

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
            {categories.length} {locale === "ar" ? "أقسام" : "departments"}
          </p>
        </Reveal>

        <Stagger className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {categories.map((cat, index) => (
            <Link
              key={cat.id}
              href={`/category/${cat.slug}`}
              data-testid="category-link"
              className={`group relative flex aspect-square flex-col justify-between border border-border p-4 transition-colors duration-2 ease-out-quint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${TONES[index % TONES.length]}`}
            >
              <span className="tnum font-mono text-[10px] uppercase tracking-widest opacity-50">
                {String(cat.model_count).padStart(2, "0")}
              </span>
              <span>
                <span className="block font-display text-[clamp(1.1rem,2vw,1.6rem)] uppercase leading-none">
                  {locale === "ar" ? cat.name_ar : cat.name_en}
                </span>
                <span className="mt-2 flex items-center gap-1 text-caption opacity-70">
                  {locale === "ar" ? "تسوّق" : "Shop"}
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
