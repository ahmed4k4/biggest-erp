"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatPrice, useCart } from "@/store/cart";
import { trackPurchase } from "@/lib/pixel";

/**
 * Order placed.
 *
 * ## Why the cart is cleared HERE
 *
 * Checkout creates the order and opens WhatsApp, then navigates. If the shopper
 * closes the WhatsApp tab and comes back, the basket must already be empty — the
 * order exists and holding the same items again invites a duplicate. Clearing on
 * this page (not on submit) means a *failed* submit leaves the cart intact.
 *
 * ## Static export and query strings
 *
 * `output: "export"` prerenders this page once; `useSearchParams` must therefore sit
 * behind a `Suspense` boundary or the build fails. The order id is read from the URL,
 * which is the only place it can come from on a static host.
 */
function OrderSuccessInner() {
  const params = useSearchParams();
  const orderId = params.get("id");
  const orderNumber = params.get("number");
  const lines = useCart((s) => s.lines);
  const clear = useCart((s) => s.clear);
  const subtotal = useCart((s) => s.lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0));

  const [fired, setFired] = useState(false);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    // Capture the amount, then empty the basket, then report the purchase once.
    if (fired) return;
    setTotal(subtotal);
    trackPurchase({
      content_ids: lines.map((l) => l.productId),
      value: subtotal / 100,
      currency: "EGP",
      num_items: lines.reduce((n, l) => n + l.qty, 0),
      order_id: orderId ?? undefined,
    });
    clear();
    setFired(true);
    // Runs once for this order id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <p className="text-caption uppercase tracking-widest text-muted">Order received</p>
      <h1 className="mt-3 text-display font-semibold leading-none">Thank you.</h1>

      {orderNumber ? (
        <p data-testid="order-number" className="mt-6 text-body">
          Order <span className="font-semibold tabular-nums">{orderNumber}</span> is reserved.
        </p>
      ) : (
        <p className="mt-6 text-body">Your order is reserved.</p>
      )}

      {total !== null && total > 0 ? (
        <p className="mt-2 text-small text-muted">Total {formatPrice(total)}</p>
      ) : null}

      <p className="mx-auto mt-8 max-w-md text-small leading-relaxed text-muted">
        The shop will confirm delivery on WhatsApp. If the message did not open, send it from the
        chat and quote the order number above.
      </p>

      <Link
        href="/"
        className="mt-12 inline-block border border-fg px-8 py-4 text-small uppercase tracking-widest"
      >
        Continue shopping
      </Link>
    </div>
  );
}

export default function OrderSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl px-6 py-24">
          <div className="h-8 w-48 animate-pulse bg-surface" aria-hidden />
        </div>
      }
    >
      <OrderSuccessInner />
    </Suspense>
  );
}
