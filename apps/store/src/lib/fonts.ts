import localFont from "next/font/local";

/**
 * BIGGEST type system — **local files only** (D-87).
 *
 * ## Why not `next/font/google`
 *
 * It does not embed the fonts in the build; it fetches them from
 * `fonts.gstatic.com` at build time and self-hosts the result. That makes the
 * build depend on the network, and in GitHub Actions the fetch returns nothing,
 * which is what produced:
 *
 *     TypeError: Cannot read properties of null (reading '1')
 *       at next/dist/compiled/@next/font/dist/google/loader.js
 *
 * `@fontsource/*` is the same upstream font (Google Fonts, OFL-1.1) shipped as a
 * normal dependency, so the `.woff2` files are in `node_modules` when the build
 * starts. `next/font/local` reads them from disk, hashes and fingerprints them
 * exactly as the google loader would — same CSS variables, same `display: swap`,
 * zero requests at runtime — and the build no longer has an external dependency
 * it can fail on.
 *
 * The paths are relative to this file, so they land inside `apps/store/node_modules`
 * (where the package is installed), and the `src` array is keyed by weight because
 * one family is several files here.
 *
 * ## What a variable is for
 *
 * Each family exposes a CSS variable that the shared Tailwind preset maps onto
 * --font-sans / --font-display / --font-ar / --font-ar-display / --font-mono.
 *
 * Notes
 *  - Anton ships a single 400 cut by design; asking for 700 would trigger a
 *    synthetic bold that smears the condensed strokes.
 *  - Alexandria carries 700/800 for Arabic display headings.
 *  - IBM Plex Sans Arabic carries the UI weights 400/600.
 *  - The Arabic families keep **both** the `arabic` and `latin` subsets: Arabic
 *    text in Egypt is full of Latin digits, and a file without them renders zeros.
 */

export const interTight = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-inter-tight",
  preload: true,
  fallback: ["system-ui", "-apple-system", "Segoe UI", "sans-serif"],
});

export const anton = localFont({
  src: "../../node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2",
  display: "swap",
  variable: "--font-anton",
  weight: "400",
  preload: true,
  fallback: ["Impact", "Haettenschweiler", "sans-serif-condensed"],
});

export const alexandria = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-arabic-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-arabic-800-normal.woff2",
      weight: "800",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-latin-800-normal.woff2",
      weight: "800",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-alexandria",
  // Preloaded: it paints the LCP sentence on the storefront.
  preload: true,
  fallback: ["Segoe UI", "Tahoma", "Arial", "sans-serif"],
});

export const plexArabic = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-plex-arabic",
  // Only the two weights the UI actually uses at text sizes. Every extra weight
  // is another font file competing for the critical path — and this family
  // paints the announcement bar, which is the LCP element.
  preload: true,
  // Metric-compatible fallback: without it, swapping from the system Arabic face
  // to Plex shifts every line and registers as CLS (~0.05 before this).
  fallback: ["Segoe UI", "Tahoma", "Arial", "sans-serif"],
});

export const jetbrainsMono = localFont({
  src: [
    {
      path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-jetbrains-mono",
  preload: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
});

/** All five variables, applied to <html className>. */
export const fontVariables = [
  interTight.variable,
  anton.variable,
  alexandria.variable,
  plexArabic.variable,
  jetbrainsMono.variable,
].join(" ");
