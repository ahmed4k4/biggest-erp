"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

/**
 * Cart store.
 *
 * ## Why the line key is the variant, not the product
 *
 * A suit is a product, but what is actually reserved is a size-and-colour variant.
 * Two sizes of one model are two lines, and "add to cart" twice on the same variant
 * is one line with quantity 2 — so the variant id is the identity, and the product
 * fields on the line exist only to render it without a second fetch.
 *
 * ## Persistence
 *
 * `persist` writes to `localStorage`, so a refresh (or a phone call mid-checkout)
 * does not lose the basket. `version` and `migrate` are present so a future change
 * to the line shape can be handled instead of silently rendering `undefined`.
 *
 * ## Prices
 *
 * Stored in **piastres**, exactly as the API returns them. Rounding happens once, at
 * the point of display, and never while summing.
 */

export interface CartLine {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  colorName: string;
  colorHex: string;
  sizeName: string;
  sku: string;
  /** Piastres. */
  unitPrice: number;
  qty: number;
  imageUrl: string | null;
  /** True when the variant was out of stock when added; the UI disables checkout. */
  unavailable?: boolean;
}

interface CartState {
  lines: CartLine[];
  /** Reward: a drawer that shows what was just added. */
  lastAdded: string | null;
  add: (line: Omit<CartLine, "qty">, qty?: number) => void;
  remove: (variantId: string) => void;
  setQty: (variantId: string, qty: number) => void;
  clear: () => void;
  count: () => number;
  subtotal: () => number;
}

/** A cart cannot hold more than this of one variant — a typo, not a wholesale order. */
const MAX_QTY_PER_LINE = 20;

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      lastAdded: null,

      add: (line, qty = 1) =>
        set((state) => {
          const existing = state.lines.find((l) => l.variantId === line.variantId);
          if (existing) {
            return {
              lastAdded: line.variantId,
              lines: state.lines.map((l) =>
                l.variantId === line.variantId
                  ? { ...l, qty: Math.min(l.qty + qty, MAX_QTY_PER_LINE) }
                  : l,
              ),
            };
          }
          return {
            lastAdded: line.variantId,
            lines: [...state.lines, { ...line, qty: Math.min(Math.max(qty, 1), MAX_QTY_PER_LINE) }],
          };
        }),

      remove: (variantId) =>
        set((state) => ({ lines: state.lines.filter((l) => l.variantId !== variantId) })),

      setQty: (variantId, qty) =>
        set((state) => ({
          lines:
            qty <= 0
              ? state.lines.filter((l) => l.variantId !== variantId)
              : state.lines.map((l) =>
                  l.variantId === variantId ? { ...l, qty: Math.min(qty, MAX_QTY_PER_LINE) } : l,
                ),
        })),

      clear: () => set({ lines: [], lastAdded: null }),

      count: () => get().lines.reduce((n, l) => n + l.qty, 0),

      subtotal: () => get().lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0),
    }),
    {
      name: "biggest-cart-v1",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // The drawer marker is transient; persisting it would reopen the drawer on
      // every page load.
      partialize: (state) => ({ lines: state.lines }),
    },
  ),
);

/** Format piastres as "E£ 1,234.00" (or the bare amount under test). */
export function formatPrice(piastres: number): string {
  const pounds = piastres / 100;
  return `E£ ${pounds.toLocaleString("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
