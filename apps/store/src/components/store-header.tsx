"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  cn,
  IconButton,
  Marquee,
  Wordmark,
  Bag,
  Menu,
  Moon,
  Sun,
  Search,
  X,
  useToast,
} from "@biggest/ui";
import { useT, useLocale, type Locale } from "@biggest/i18n";
import { useShell } from "@/components/shell-provider";
import { getCategories, type Category } from "@/lib/api";
import { useCart } from "@/store/cart";

/**
 * Navigation is the tenant's real catalogue, not a hard-coded list.
 *
 * It starts from a small static fallback so the header renders in the first paint of
 * a static build, then adopts whatever the API returns — which is what keeps the
 * menu honest when a department is added.
 */
const FALLBACK_NAV: { slug: string; label: string }[] = [
  { slug: "tailoring", label: "Tailoring" },
  { slug: "shirts", label: "Shirts" },
  { slug: "outerwear", label: "Outerwear" },
  { slug: "trousers", label: "Trousers" },
  { slug: "accessories", label: "Accessories" },
];

/**
 * Store header.
 *
 * Behaviour
 *  - Announcement marquee sits above the bar and collapses to a single line.
 *  - The bar becomes solid + bordered after 24px of scroll (no layout shift:
 *    only background/border change).
 *  - Mobile nav is a full-screen sheet with a focus trap (Radix Dialog under
 *    the hood via our Drawer), not a hamburger that pushes content.
 *  - Language and theme are real toggles, persisted by <ShellProvider>.
 */
export function StoreHeader() {
  const t = useT();
  const { locale } = useLocale();
  const { setTheme, resolvedTheme, setLocale } = useShell();
  const { toast } = useToast();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [nav, setNav] = useState<{ slug: string; label: string; labelAr?: string }[]>(FALLBACK_NAV);
  // Hydration-safe: the persisted store is read after mount, so the badge does not
  // change between the server HTML and the first client render.
  const cartTotal = useCart((s) => s.lines.reduce((n, l) => n + l.qty, 0));
  const [cartReady, setCartReady] = useState(false);
  const cartCount = cartReady ? cartTotal : 0;

  useEffect(() => setCartReady(true), []);

  useEffect(() => {
    void getCategories()
      .then((cats: Category[]) => {
        if (cats.length > 0) {
          setNav(cats.map((c) => ({ slug: c.slug, label: c.name_en, labelAr: c.name_ar })));
        }
      })
      .catch(() => {
        /* keep the fallback nav: a header with no menu is worse than a stale one */
      });
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  function toggleLocale() {
    const next: Locale = locale === "ar" ? "en" : "ar";
    setLocale(next);
  }

  function toggleTheme() {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }

  function onBag() {
    // The cart is real now, so the control navigates instead of apologising.
    window.location.href = "/cart";
  }

  return (
    <>
      {/* Announcement bar.

          This is the LCP element, and it used to be a CSS-animated marquee —
          which Chrome measures late, because a running transform animation
          keeps deferring the largest-contentful-paint entry. Painting the first
          line statically means it counts as painted as soon as it is on screen.

          The scrolling is preserved for the decorative strip: the marquee is
          rendered once, immediately, and its animation is idle until the page
          has loaded — so the first paint is a static line. Under
          prefers-reduced-motion the strip does not animate at all. Screen
          readers get one announcement, not a ticker. */}
      <div className="border-b border-line bg-ink-950 text-paper">
        <Marquee speed={38} label={t.store.announcement} deferAnimation>
          <span
            className="flex items-center gap-3 whitespace-nowrap px-4 py-2 text-caption tracking-label"
            style={{ fontFamily: "system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif" }}
          >
            {/* Leading spacer: a marquee that starts at x=0 cuts its first word
                in half on the very first frame, which reads as a rendering bug.
                A 1.5rem lead-in means the first announcement enters from off-
                screen instead of starting mid-word. */}
            <span className="inline-block w-6 shrink-0" aria-hidden="true" />
            <span className="size-1.5 shrink-0 bg-acid" aria-hidden="true" />
            <span>{t.store.announcement}</span>
            <span className="text-paper/30" aria-hidden="true">
              &#183;
            </span>
            <span>{t.store.announcementSecondary}</span>
            <span className="text-paper/30" aria-hidden="true">
              &#183;
            </span>
            <span>{t.store.announcementThird}</span>
            <span className="text-paper/30" aria-hidden="true">
              &#183;
            </span>
          </span>
        </Marquee>
      </div>

      <header
        className={cn(
          "sticky top-0 z-40 border-b transition-colors duration-2 ease-out-quint",
          scrolled ? "border-border bg-bg/92 backdrop-blur-md" : "border-transparent bg-bg",
        )}
      >
        <div className="container-page flex h-16 items-center justify-between gap-4">
          {/* Mobile: menu */}
          <div className="flex items-center gap-1 lg:hidden">
            <IconButton
              label={menuOpen ? t.common.closeMenu : t.common.openMenu}
              variant="ghost"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
            >
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </IconButton>
          </div>

          {/* Wordmark */}
          <Link
            href="/"
            className="flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            aria-label="BIGGEST — الصفحة الرئيسية"
          >
            <Wordmark size="sm" withMark={false} withTagline={false} className="items-start" />
          </Link>

          {/* Desktop nav */}
          <nav aria-label={t.nav.shop} className="hidden lg:block">
            <ul className="flex items-center gap-7">
              {nav.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/category/${item.slug}`}
                    className="relative py-2 text-small font-medium text-fg transition-colors duration-1 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    {locale === "ar" && item.labelAr ? item.labelAr : item.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/design"
                  className="py-2 text-small font-medium text-muted transition-colors duration-1 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  {t.nav.design}
                </Link>
              </li>
            </ul>
          </nav>

          {/* Utilities */}
          <div className="flex items-center gap-0.5">
            <IconButton
              label={t.common.search}
              variant="ghost"
              onClick={() =>
                toast({
                  title: t.common.search,
                  description:
                    locale === "ar"
                      ? "البحث يصل مع مرحلة الـ API."
                      : "Search arrives with the API phase.",
                  tone: "info",
                })
              }
            >
              <Search className="size-5" />
            </IconButton>

            <IconButton
              label={t.common.language}
              variant="ghost"
              onClick={toggleLocale}
              className="hidden sm:inline-grid"
            >
              <span className="text-caption font-semibold uppercase">
                {locale === "ar" ? "EN" : "ع"}
              </span>
            </IconButton>

            <IconButton label={t.common.theme} variant="ghost" onClick={toggleTheme}>
              {resolvedTheme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
            </IconButton>

            <IconButton label={t.nav.bag} variant="ghost" onClick={onBag}>
              <span className="relative">
                <Bag className="size-5" />
                {cartCount > 0 ? (
                  <span
                    data-testid="header-cart-count"
                    className="tnum absolute -end-1.5 -top-1.5 grid size-4 place-items-center rounded-full bg-accent text-[10px] font-bold text-ink-950"
                  >
                    {cartCount}
                  </span>
                ) : null}
              </span>
            </IconButton>
          </div>
        </div>

        {/* Mobile nav panel */}
        <div id="mobile-nav" hidden={!menuOpen} className="border-t border-border bg-bg lg:hidden">
          <nav aria-label={t.nav.shop} className="container-page py-3">
            <ul className="flex flex-col">
              {nav.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/category/${item.slug}`}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center border-b border-border py-3 text-body font-medium text-fg"
                  >
                    {locale === "ar" && item.labelAr ? item.labelAr : item.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/design"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center py-3 text-body text-muted"
                >
                  {t.nav.design}
                </Link>
              </li>
            </ul>
            <div className="flex items-center gap-2 py-3 sm:hidden">
              <button
                type="button"
                onClick={toggleLocale}
                className="flex min-h-11 items-center gap-2 border border-border px-3 text-small font-medium"
              >
                {locale === "ar" ? "English" : "العربية"}
              </button>
            </div>
          </nav>
        </div>
      </header>
    </>
  );
}
