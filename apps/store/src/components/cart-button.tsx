"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useCart } from "@/store/cart";

/**
 * The cart affordance in the header.
 *
 * Reads the persisted store, so the badge is correct on first paint after a
 * refresh. `mounted` defers the count until hydration: `localStorage` does not
 * exist on the server, and rendering a number that then changes is a hydration
 * mismatch that React will not patch.
 */
export function CartButton() {
  const count = useCart((s) => s.lines.reduce((n, l) => n + l.qty, 0));
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  return (
    <Link
      href="/cart"
      className="relative inline-flex items-center gap-2 border border-line px-4 py-2 text-small font-medium text-fg transition-colors hover:border-fg"
      aria-label={mounted ? `Cart, ${count} items` : "Cart"}
    >
      <span>Cart</span>
      <span
        data-testid="cart-count"
        className="inline-flex h-5 min-w-5 items-center justify-center border border-fg px-1 text-caption tabular-nums"
      >
        {mounted ? count : 0}
      </span>
    </Link>
  );
}
