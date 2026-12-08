import localFont from "next/font/local";

/**
 * BIGGEST type system — **local files only** (D-87).
 *
 * The same module as the storefront's, with the console's own weight choices.
 * `next/font/google` fetched from `fonts.gstatic.com` at build time, and in a CI
 * runner that fetch returns `null` instead of a font object — the `loader.js`
 * `Cannot read properties of null (reading '1')` crash. `@fontsource/*` ships the
 * identical files as a dependency, and `next/font/local` reads them from disk, so
 * the build has no network step to fail.
 *
 * Each family exposes a CSS variable that the shared Tailwind preset maps onto
 * --font-sans / --font-display / --font-ar / --font-ar-display / --font-mono.
 *
 * Notes
 *  - Anton ships a single 400 cut by design; asking for 700 would trigger a
 *    synthetic bold that smears the condensed strokes.
 *  - Alexandria carries 700/800/900 for Arabic display headings in the console.
 *  - IBM Plex Sans Arabic carries the UI weights 400/500/600.
 *  - The Arabic families keep both the `arabic` and `latin` subsets: Arabic text
 *    here is full of Latin digits, and a file without them renders zeros.
 */

// Every `localFont` value must be a literal — the Next loader reads this file
// statically, so a built-up array (`flatMap`, a template string) is rejected with
// "Font loader values must be explicitly written literals". Hence the repetition.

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
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-arabic-900-normal.woff2",
      weight: "900",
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
    {
      path: "../../node_modules/@fontsource/alexandria/files/alexandria-latin-900-normal.woff2",
      weight: "900",
      style: "normal",
    },
  ],
  display: "swap",
  variable: "--font-alexandria",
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
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-500-normal.woff2",
      weight: "500",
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
      path: "../../node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-500-normal.woff2",
      weight: "500",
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
  preload: true,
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
