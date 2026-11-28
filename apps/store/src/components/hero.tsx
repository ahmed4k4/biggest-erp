"use client";

import Link from "next/link";
import { ArrowRight, Button, CountUp, Magnetic, Reveal, Stagger } from "@biggest/ui";
import { formatNumber, useLocale, useT } from "@biggest/i18n";

/**
 * Hero — oversized outline "BIGGEST", a single lede, two actions, and one
 * editorial panel.
 *
 * Composition rules from the direction:
 *  - The wordmark is *outline* type (stroke, no fill) so it reads as a graphic
 *    field rather than shouting; the lede carries the meaning.
 *  - Desktop is a 12-col grid: 8 columns of type, 4 columns of image, with the
 *    stats row spanning the full width BELOW both — never inside the type
 *    column (that is what caused the stats to overlap the panel).
 *  - Mobile stacks: kicker → wordmark → lede → actions → stats → image.
 */
export function Hero() {
  const t = useT();
  const { locale } = useLocale();

  const stats = [
    { value: 31, label: t.store.manifestoStat1 },
    { value: 5, label: t.store.manifestoStat2 },
    { value: 120, label: t.store.manifestoStat3 },
  ];

  return (
    <section
      aria-labelledby="hero-title"
      className="relative overflow-hidden border-b border-border"
    >
      <div className="container-page py-10 lg:py-16">
        <div className="grid items-stretch gap-8 lg:grid-cols-12 lg:gap-6">
          {/* Type block */}
          <div className="flex flex-col justify-between lg:col-span-8">
            <div>
              <Reveal
                as="p"
                className="text-caption font-medium uppercase tracking-wide-label text-muted"
              >
                {t.store.heroKicker}
              </Reveal>

              <Reveal delay={80}>
                <h1 id="hero-title" className="mt-3">
                  {/* The visible wordmark is outline type and is hidden from AT
                      (it is decorative rendering of the brand). This span is the
                      accessible name — one coherent sentence, with punctuation,
                      because concatenating the brand and the subtitle produced
                      "…من القصّBIGGEST" when read by a screen reader. */}
                  <span className="sr-only">
                    {locale === "ar"
                      ? "بيجست — عشرة مستويات من القصّ"
                      : "BIGGEST — ten levels of cutting"}
                  </span>
                  <span
                    className="hero-outline block min-h-[0.92em] select-none"
                    aria-hidden="true"
                  >
                    BIGGEST
                  </span>
                </h1>
              </Reveal>

              <Reveal delay={160} className="mt-5 max-w-xl">
                <p className="text-body-lg font-medium text-fg">{t.store.heroSubtitle}</p>
                <p className="mt-2.5 text-body text-muted">{t.store.heroLede}</p>
              </Reveal>

              <Reveal delay={240} className="mt-7 flex flex-wrap items-center gap-3">
                <Magnetic strength={6}>
                  <Button size="lg" variant="solid" asChild>
                    <Link href="#new-arrivals">
                      {t.store.heroPrimary}
                      <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                </Magnetic>
                <Button size="lg" variant="outline" asChild>
                  <Link href="#branches">{t.store.heroSecondary}</Link>
                </Button>
              </Reveal>
            </div>

            {/* Stats — full width of the type column, its own row */}
            <Stagger className="mt-10 grid grid-cols-3 gap-4 border-t border-border pt-5 lg:mt-12">
              {stats.map((stat) => (
                <div key={stat.label}>
                  <p className="tnum text-[clamp(1.5rem,2.6vw,2.1rem)] font-semibold leading-none text-fg">
                    <CountUp
                      value={stat.value}
                      format={(n) => formatNumber(Math.round(n), locale)}
                    />
                  </p>
                  <p className="mt-1.5 text-caption leading-snug text-muted">{stat.label}</p>
                </div>
              ))}
            </Stagger>
          </div>

          {/* Editorial panel */}
          <div className="lg:col-span-4">
            <Reveal from="end" delay={120} className="h-full">
              <div className="relative h-full min-h-64 w-full overflow-hidden border border-ink-800 bg-ink-950">
                <span className="bg-hatch absolute inset-0 opacity-20" aria-hidden="true" />
                <span
                  className="absolute inset-0 opacity-[0.13]"
                  aria-hidden="true"
                  style={{
                    backgroundImage:
                      "radial-gradient(circle at 50% 32%, var(--paper) 0, transparent 58%)",
                  }}
                />
                <div className="absolute inset-x-5 bottom-5">
                  <p className="font-display text-[clamp(1.8rem,3.2vw,2.6rem)] uppercase leading-[0.88] text-paper">
                    Winter
                    <br />
                    2026
                  </p>
                  <p className="mt-3 font-mono text-[10px] uppercase leading-relaxed tracking-mono text-paper/60">
                    Cairo · Biella wool · No. 001
                  </p>
                </div>
                <span className="tnum absolute end-4 top-4 font-mono text-[10px] tracking-widest text-paper/50">
                  01/04
                </span>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
