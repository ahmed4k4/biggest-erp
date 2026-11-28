/**
 * @biggest/config — programmatic entry point.
 *
 * The interesting surface of this package is CSS + JSON (the Tailwind preset
 * and the tsconfig bases), both exported via package.json `exports`. This
 * module only re-exports small shared constants that apps need in TS.
 */

/** Brand constants shared by store + admin shells. */
export const BRAND = {
  name: "BIGGEST",
  tagline: "FASHION COLLECTION MEN'S WEAR",
  taglineAr: "مجموعة أزياء الرجال",
  localeDefault: "ar",
  locales: ["ar", "en"] as const,
  currency: "EGP",
} as const;

/** Breakpoints, kept in sync with the Tailwind preset and the screenshot matrix. */
export const BREAKPOINTS = {
  xs: 360,
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1440,
} as const;

/** Motion durations (ms) — mirror of the --dur-* CSS variables. */
export const DURATION = {
  fast: 150,
  base: 250,
  slow: 450,
  cinematic: 700,
} as const;
