"use client";

import { ArrowRight, Button, Reveal } from "@biggest/ui";
import { useT } from "@biggest/i18n";
import type { Branch } from "@/lib/api";

/**
 * Manifesto — the one paragraph that explains the house, set on ink so the page
 * has a deliberate tonal break between the product rails.
 *
 * The branch list is real: `branches` comes from the storefront API, so the "find a
 * branch" promise names the shops that actually exist rather than a fixture.
 */
export function Manifesto({ branches }: { branches: Branch[] }) {
  const t = useT();

  return (
    <section
      id="manifesto"
      aria-labelledby="manifesto-title"
      className="relative overflow-hidden border-y border-line bg-ink-950 text-paper"
    >
      <div
        aria-hidden="true"
        className="bg-blueprint pointer-events-none absolute inset-0 opacity-[0.06]"
      />
      <div className="container-page relative grid gap-10 py-16 lg:grid-cols-12 lg:py-24">
        <Reveal className="lg:col-span-3">
          <p className="text-caption font-medium uppercase tracking-wide-label text-paper/50">
            {t.store.manifestoKicker}
          </p>
          <p className="tnum mt-6 font-mono text-caption text-paper/40">1994 — 2026</p>
        </Reveal>

        <div className="lg:col-span-9">
          <Reveal delay={80}>
            <h2
              id="manifesto-title"
              className="max-w-3xl text-balance text-[clamp(1.6rem,3.4vw,2.75rem)] font-semibold leading-[1.15] tracking-tight text-paper"
            >
              {t.store.manifestoTitle}
            </h2>
          </Reveal>

          <Reveal delay={140} className="mt-6 max-w-2xl">
            <p className="text-body-lg leading-relaxed text-paper/75">{t.store.manifestoBody}</p>
          </Reveal>

          <Reveal delay={200} className="mt-8">
            <Button variant="signal" asChild>
              <a href="#branches">
                {t.store.manifestoCta}
                <ArrowRight className="size-4" />
              </a>
            </Button>
          </Reveal>

          {/* Branches — the "find a branch" promise, made concrete */}
          <div className="mt-12 border-t border-line pt-6">
            <h3 className="text-caption font-medium uppercase tracking-kicker text-paper/50">
              {t.nav.branches}
            </h3>
            <ul
              id="branches"
              className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5"
            >
              {branches.map((branch) => (
                <li key={branch.id} className="text-small text-paper/80">
                  <span className="block font-medium text-paper">{branch.name_ar}</span>
                  <span className="tnum block text-caption text-paper/50">{branch.city_ar}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
