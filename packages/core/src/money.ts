import type { MinorUnits } from "./types";

/** 1 EGP = 100 piastres. All arithmetic happens in minor units. */
export const PIASTRES_PER_POUND = 100;

/** Convert pounds (display input) to minor units (storage). */
export function toMinor(pounds: number): MinorUnits {
  return Math.round(pounds * PIASTRES_PER_POUND) as MinorUnits;
}

/** Convert minor units back to a pounds float — display only, never store. */
export function toPounds(minor: MinorUnits): number {
  return minor / PIASTRES_PER_POUND;
}

/** Format minor units for a human: 125000 -> "1,250.00 EGP" style input. */
export function minorToInput(minor: MinorUnits): string {
  return (minor / PIASTRES_PER_POUND).toFixed(2);
}

/**
 * Sum a list of minor-unit amounts. Integer addition only, so no float drift
 * on a receipt with 40 lines.
 */
export function sumMinor(values: readonly MinorUnits[]): MinorUnits {
  return values.reduce<number>((acc, value) => acc + value, 0) as MinorUnits;
}

/**
 * Apply a percentage discount (e.g. 15 for 15%) and round half-up to the
 * nearest piastre. Percentage is a plain number, not a ratio.
 */
export function applyDiscount(minor: MinorUnits, percent: number): MinorUnits {
  if (percent <= 0) return minor;
  if (percent >= 100) return 0 as MinorUnits;
  const discounted = Math.round((minor * (100 - percent)) / 100);
  return discounted as MinorUnits;
}

/**
 * Stock that can actually be sold: on-hand minus reserved, floored at zero.
 */
export function availableStock(onHand: number, reserved: number): number {
  return Math.max(0, onHand - reserved);
}

/** True when a SKU has fallen to or below its reorder point. */
export function isLowStock(available: number, reorderPoint: number): boolean {
  return available <= reorderPoint;
}
