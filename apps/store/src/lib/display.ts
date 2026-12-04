/**
 * Display types for the storefront's presentational components.
 *
 * These describe what a *card* renders — not what the API returns. They used to live
 * in `data/mock-products.ts` alongside the Phase-1 fixture; the fixture is gone (the
 * data is real now, see `lib/adapt.ts`), but the types are the components' contract
 * and stay.
 */
import type { Category, Size } from "@biggest/core";

export type DisplayColorway = {
  key: string;
  nameAr: string;
  nameEn: string;
  /** Swatch value. Hex is allowed here: it describes a dye, not a token. */
  hex: string;
};

export type DisplayProduct = {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  category: Category;
  categoryAr: string;
  categoryEn: string;
  price: number;
  compareAtPrice?: number;
  tone: "ink" | "sand" | "paper" | "line";
  sizes: Size[];
  colorways: DisplayColorway[];
  isNew?: boolean;
  soldOut?: boolean;
  lowStock?: boolean;
  /** Short editorial line used on hover / in the rail. */
  noteAr: string;
  noteEn: string;
};
