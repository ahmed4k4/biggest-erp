"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPrice, useCart } from "@/store/cart";

/**
 * The cart.
 *
 * All state is client-side (Zustand + localStorage), so this page is a single
 * island in an otherwise static export. `mounted` guards the first render: the
 * server has no `localStorage`, and rendering a total that then changes is a
 * hydration mismatch.
 */
export default function CartPage() {
  const lines = useCart((s) => s.lines);
  const setQty = useCart((s) => s.setQty);
  const remove = useCart((s) => s.remove);
  const subtotal = useCart((s) => s.lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0));

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-24">
        <div className="h-8 w-40 animate-pulse bg-surface" aria-hidden />
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-24 text-center">
        <h1 className="text-heading font-semibold">Your cart is empty</h1>
        <p className="mt-4 text-small text-muted">
          Nothing selected yet. The collection is one click away.
        </p>
        <Link
          href="/"
          className="mt-10 inline-block border border-fg px-8 py-4 text-small uppercase tracking-widest"
        >
          Browse the collection
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-16">
      <h1 className="text-display font-semibold leading-none">Cart</h1>

      <ul data-testid="cart-lines" className="mt-10 divide-y divide-line border-y border-line">
        {lines.map((line) => (
          <li key={line.variantId} className="flex flex-wrap items-center gap-6 py-6">
            <div className="flex-1">
              <Link
                href={`/product/${line.productId}`}
                className="text-body font-medium hover:underline"
              >
                {line.productName}
              </Link>
              <p className="mt-1 text-caption text-muted">
                {line.colorName} / {line.sizeName} - {line.sku}
              </p>
            </div>

            <div className="flex items-center border border-line">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty(line.variantId, line.qty - 1)}
                className="px-3 py-2 text-small hover:bg-surface"
              >
                -
              </button>
              <span
                data-testid="line-qty"
                className="min-w-10 px-3 py-2 text-center text-small tabular-nums"
              >
                {line.qty}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty(line.variantId, line.qty + 1)}
                className="px-3 py-2 text-small hover:bg-surface"
              >
                +
              </button>
            </div>

            <p className="w-28 text-right text-small tabular-nums">
              {formatPrice(line.unitPrice * line.qty)}
            </p>

            <button
              type="button"
              onClick={() => remove(line.variantId)}
              className="text-caption uppercase tracking-widest text-muted underline hover:text-fg"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-10 flex flex-col items-end gap-4">
        <div className="flex w-full max-w-xs justify-between text-small">
          <span className="text-muted">Subtotal</span>
          <span data-testid="cart-subtotal" className="font-medium tabular-nums">
            {formatPrice(subtotal)}
          </span>
        </div>
        <div className="flex w-full max-w-xs justify-between text-small">
          <span className="text-muted">Shipping</span>
          <span className="text-muted">Calculated on delivery</span>
        </div>
        <div className="flex w-full max-w-xs justify-between border-t border-line pt-4 text-body font-semibold">
          <span>Total</span>
          <span data-testid="cart-total" className="tabular-nums">
            {formatPrice(subtotal)}
          </span>
        </div>

        <Link
          href="/checkout"
          data-testid="checkout-link"
          className="w-full max-w-xs border border-fg bg-fg px-6 py-4 text-center text-small font-medium uppercase tracking-widest text-bg"
        >
          Checkout
        </Link>
      </div>
    </div>
  );
}
