import {
  Alexandria,
  Anton,
  IBM_Plex_Sans_Arabic,
  Inter_Tight,
  JetBrains_Mono,
} from "next/font/google";

/**
 * BIGGEST type system.
 *
 * `next/font/google` downloads and self-hosts the files at build time, so the
 * deployed static site makes **zero** requests to Google — no third-party
 * connection, no layout shift, no CLS, and the fonts are cached by the CDN
 * alongside the HTML.
 *
 * Each family exposes a CSS variable that the shared Tailwind preset maps onto
 * --font-sans / --font-display / --font-ar / --font-ar-display / --font-mono.
 *
 * Notes
 *  - Anton ships a single 400 cut by design; asking for 700 would trigger a
 *    synthetic bold that smears the condensed strokes.
 *  - Alexandria carries 700/800/900 for Arabic display headings.
 *  - IBM Plex Sans Arabic carries the UI weights 400/500/600.
 */

export const interTight = Inter_Tight({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter-tight",
  weight: ["400", "500", "600", "700"],
  preload: true,
});

export const anton = Anton({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-anton",
  weight: "400",
  preload: true,
});

export const alexandria = Alexandria({
  subsets: ["arabic", "latin"],
  display: "swap",
  variable: "--font-alexandria",
  weight: ["700", "800"],
  // Preloaded: it paints the LCP sentence on the storefront.
  preload: true,
  // A tight fallback metric keeps the swap invisible instead of reflowing.
  adjustFontFallback: true,
});

export const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  display: "swap",
  variable: "--font-plex-arabic",
  // Only the two weights the UI actually uses at text sizes. Every extra weight
  // is another font file competing for the critical path — and this family
  // paints the announcement bar, which is the LCP element.
  weight: ["400", "600"],
  preload: true,
  // Metric-compatible fallback: without it, swapping from the system Arabic face
  // to Plex shifts every line and registers as CLS (~0.05 before this).
  adjustFontFallback: true,
  fallback: ["Segoe UI", "Tahoma", "Arial", "sans-serif"],
});

export const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jetbrains-mono",
  weight: ["400", "500"],
  preload: false,
});

/** All five variables, applied to <html className>. */
export const fontVariables = [
  interTight.variable,
  anton.variable,
  alexandria.variable,
  plexArabic.variable,
  jetbrainsMono.variable,
].join(" ");
