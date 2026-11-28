"use client";

import Link from "next/link";
import { ArrowRight, Button, Input, Wordmark } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";

/**
 * Store footer — newsletter, three link columns, legal row.
 * All links are real anchors (even if they land on `#`), because a footer of
 * `onClick` divs is invisible to keyboards and screen readers.
 */
export function StoreFooter() {
  const t = useT();
  const { locale } = useLocale();

  const columns = [
    {
      title: t.store.footerShop,
      links: [
        { label: t.nav.tailoring, href: "#tailoring" },
        { label: t.nav.shirts, href: "#shirts" },
        { label: t.nav.outerwear, href: "#outerwear" },
        { label: t.nav.trousers, href: "#trousers" },
        { label: t.nav.accessories, href: "#accessories" },
      ],
    },
    {
      title: t.store.footerHouse,
      // "الدار" is already the column heading, so the first link is the story
      // rather than the same word twice (which read as a duplicated entry).
      links: [
        { label: locale === "ar" ? "قصتنا" : "Our story", href: "#manifesto" },
        { label: t.nav.branches, href: "#branches" },
        { label: t.store.footerCareers, href: "#careers" },
      ],
    },
    {
      title: t.store.footerCare,
      links: [
        { label: t.store.footerShipping, href: "#shipping" },
        { label: t.store.footerSizing, href: "#sizing" },
        { label: t.store.footerContact, href: "#contact" },
      ],
    },
  ];

  return (
    <footer className="border-t border-line bg-ink-950 text-paper">
      <div className="container-page py-14 lg:py-20">
        <div className="grid gap-12 lg:grid-cols-12">
          {/* Newsletter */}
          <div className="lg:col-span-5">
            <Wordmark size="md" tone="light" className="items-start" />
            <p className="mt-8 max-w-sm text-body text-paper/70">{t.store.footerNewsletter}</p>
            <form
              className="mt-5 flex max-w-md flex-col gap-2 sm:flex-row sm:items-stretch"
              onSubmit={(event) => event.preventDefault()}
            >
              <label htmlFor="newsletter-email" className="sr-only">
                {t.store.footerNewsletter}
              </label>
              <div className="min-w-0 flex-1">
                <Input
                  id="newsletter-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder={t.store.footerNewsletterPlaceholder}
                  onInverse
                />
              </div>
              <Button type="submit" variant="signal" className="shrink-0 whitespace-nowrap">
                {t.store.footerNewsletterCta}
                <ArrowRight className="size-4" />
              </Button>
            </form>
          </div>

          {/* Link columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-6 lg:col-start-7">
            {columns.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <h2 className="text-caption font-medium uppercase tracking-kicker text-paper/50">
                  {col.title}
                </h2>
                <ul className="mt-3 flex flex-col">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="flex min-h-11 w-full items-center text-small text-paper/80 transition-colors duration-1 hover:text-paper hover:underline hover:decoration-1 hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        {/* Legal */}
        <div className="mt-14 flex flex-col gap-4 border-t border-line pt-6 text-caption text-paper/55 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} BIGGEST. {t.store.footerRights}{" "}
            <span className="text-paper/40">·</span> {t.store.footerMadeIn}
          </p>
          <p className="flex items-center gap-2">
            <span className="tnum" dir="ltr">
              EGP
            </span>
            <span className="text-paper/40">·</span>
            <span>{locale === "ar" ? "القاهرة، مصر" : "Cairo, Egypt"}</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
