import { create } from "zustand";
import type { CatalogItem } from "@/lib/api";

/**
 * The cart, in memory.
 *
 * Deliberately **not** persisted: a cart is the state of one customer standing at
 * the counter. Surviving an app restart would resurrect yesterday's basket and
 * invite a sale nobody meant to make. (The storefront persists because a shopper
 * can be interrupted for hours; a cashier cannot.)
 *
 * Lines are keyed by `variantId` — a size and a colour, not a product — because
 * that is what has stock and what the ledger moves.
 */

export interface CartLine {
  variantId: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  sizeName: string;
  colorName: string;
  /** Piastres, as the catalogue reported them when the line was added. */
  unitPrice: number;
  qty: number;
  /** The stock known at add time; used to cap the quantity input. */
  stock: number;
}

interface CartState {
  lines: CartLine[];
  add: (item: CatalogItem, qty?: number) => { ok: boolean; reason?: string };
  increment: (variantId: string) => void;
  decrement: (variantId: string) => void;
  setQty: (variantId: string, qty: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
  count: () => number;
  subtotal: () => number;
}

export const useCart = create<CartState>((set, get) => ({
  lines: [],

  add: (item, qty = 1) => {
    if (item.stock <= 0) return { ok: false, reason: "Out of stock in this branch." };
    const existing = get().lines.find((l) => l.variantId === item.variantId);
    if (existing) {
      // Never exceed the local stock: selling what the branch does not have is the
      // one thing an offline till must refuse (spec §6.3, the offline sale cap).
      if (existing.qty + qty > item.stock) {
        return { ok: false, reason: `Only ${item.stock} in stock.` };
      }
      set((s) => ({
        lines: s.lines.map((l) =>
          l.variantId === item.variantId ? { ...l, qty: l.qty + qty } : l,
        ),
      }));
      return { ok: true };
    }
    set((s) => ({
      lines: [
        ...s.lines,
        {
          variantId: item.variantId,
          sku: item.sku,
          nameEn: item.nameEn,
          nameAr: item.nameAr,
          sizeName: item.sizeName,
          colorName: item.colorName,
          unitPrice: item.salePrice,
          qty: Math.min(qty, item.stock),
          stock: item.stock,
        },
      ],
    }));
    return { ok: true };
  },

  increment: (variantId) =>
    set((s) => ({
      lines: s.lines.map((l) =>
        l.variantId === variantId ? { ...l, qty: Math.min(l.qty + 1, l.stock) } : l,
      ),
    })),

  decrement: (variantId) =>
    set((s) => ({
      lines: s.lines
        .map((l) => (l.variantId === variantId ? { ...l, qty: l.qty - 1 } : l))
        .filter((l) => l.qty > 0),
    })),

  setQty: (variantId, qty) =>
    set((s) => ({
      lines: s.lines
        .map((l) =>
          l.variantId === variantId ? { ...l, qty: Math.min(Math.max(0, qty), l.stock) } : l,
        )
        .filter((l) => l.qty > 0),
    })),

  remove: (variantId) => set((s) => ({ lines: s.lines.filter((l) => l.variantId !== variantId) })),

  clear: () => set({ lines: [] }),

  count: () => get().lines.reduce((n, l) => n + l.qty, 0),

  subtotal: () => get().lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0),
}));
