"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createOrder, getBranches, StorefrontError, STORE_PHONE, type Branch } from "@/lib/api";
import { validateCheckout, whatsappLink } from "@/lib/checkout";
import { formatPrice, useCart } from "@/store/cart";
import { trackInitiateCheckout } from "@/lib/pixel";

/**
 * Checkout.
 *
 * The flow is deliberately: validate locally → create the order in the API → open
 * WhatsApp → land on the success page. The order is created **before** WhatsApp so
 * the reservation exists even if the shopper never sends the message: the stock is
 * held, and the shop can follow up.
 *
 * The success page is what clears the cart, not this page — navigating away from a
 * failed WhatsApp open must not lose the basket.
 */
export default function CheckoutPage() {
  const router = useRouter();
  const lines = useCart((s) => s.lines);
  const subtotal = useCart((s) => s.lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0));

  const [mounted, setMounted] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string>("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    void getBranches()
      .then((b) => {
        setBranches(b);
        if (b[0]) setBranchId((current) => current || b[0]!.id);
      })
      .catch(() => setBranches([]));
  }, [mounted]);

  useEffect(() => {
    if (!mounted || lines.length === 0) return;
    trackInitiateCheckout({
      content_ids: lines.map((l) => l.productId),
      value: subtotal / 100,
      currency: "EGP",
      num_items: lines.reduce((n, l) => n + l.qty, 0),
    });
    // Fires once per checkout page load, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  const itemCount = useMemo(() => lines.reduce((n, l) => n + l.qty, 0), [lines]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const checked = validateCheckout({ name, phone, address, branchId });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);

    try {
      const body = (branch: string) => ({
        branchId: branch,
        lines: lines.map((l) => ({
          variant_id: l.variantId,
          qty: l.qty,
          unit_price: l.unitPrice,
        })),
      });

      // The order reserves stock in the warehouse of the branch it is placed against,
      // so the branch must actually hold every line. The order form cannot know that
      // (the catalogue's `available` flag is tenant-wide), and a customer who picks a
      // branch that is out of their size would otherwise get a bare
      // "INSUFFICIENT_STOCK". So a rejected branch is dropped from the list and the
      // order is retried against the next one; only when NO branch can fill it does
      // the customer see the error.
      //
      // The idempotency key is per ATTEMPT, not per tap: the key is bound to the
      // request body (D-53), and a retry sends a different `branch_id`, so reusing
      // one key would be refused as a mismatch (409) instead of creating the order.
      const candidates = [checked.value.branchId, ...branches.map((b) => b.id).filter((id) => id !== checked.value.branchId)];
      let created: Awaited<ReturnType<typeof createOrder>> | null = null;
      let lastError: unknown = null;
      for (const candidate of candidates) {
        try {
          created = await createOrder({ ...body(candidate), clientUuid: crypto.randomUUID() });
          break;
        } catch (error) {
          lastError = error;
          const code = error instanceof StorefrontError ? error.code : "";
          if (code !== "INSUFFICIENT_STOCK") throw error;
          // This branch cannot fill the basket; try the next one.
          setBranches((current) => current.filter((b) => b.id !== candidate));
        }
      }
      if (!created) throw lastError;

      // The message is built from what the shopper is looking at, not from the
      // response, so a slow API cannot produce a link listing different items.
      const link = whatsappLink(
        STORE_PHONE,
        {
          orderNumber: created.order.order_number,
          total: formatPrice(subtotal),
        },
        lines.map((l) => ({
          name: l.productName,
          size: l.sizeName,
          colour: l.colorName,
          qty: l.qty,
        })),
      );

      window.open(link, "_blank", "noopener,noreferrer");
      router.push(
        `/order/success?id=${created.order.id}&number=${encodeURIComponent(created.order.order_number)}`,
      );
    } catch (error) {
      if (error instanceof StorefrontError) {
        // The API names the failure; surface it rather than a generic apology.
        setFormError(error.message);
      } else {
        setFormError("Could not place the order. Please try again.");
      }
      setSubmitting(false);
    }
  }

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
        <h1 className="text-heading font-semibold">There is nothing to check out</h1>
        <Link
          href="/"
          className="mt-8 inline-block border border-fg px-8 py-4 text-small uppercase tracking-widest"
        >
          Browse the collection
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-16">
      <h1 className="text-display font-semibold leading-none">Checkout</h1>
      <p className="mt-3 text-small text-muted">
        {itemCount} {itemCount === 1 ? "item" : "items"} — {formatPrice(subtotal)}
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-10 grid gap-10 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Field
            label="Full name"
            name="name"
            value={name}
            onChange={setName}
            error={errors.name}
            autoComplete="name"
          />
          <Field
            label="Mobile number"
            name="phone"
            value={phone}
            onChange={setPhone}
            error={errors.phone}
            placeholder="01012345678"
            inputMode="tel"
            autoComplete="tel"
          />
          <Field
            label="Delivery address"
            name="address"
            value={address}
            onChange={setAddress}
            error={errors.address}
            multiline
            autoComplete="street-address"
          />

          {branches.length > 0 ? (
            <label className="block">
              <span className="mb-2 block text-caption uppercase tracking-widest text-muted">
                Branch
              </span>
              <select
                name="branchId"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full border border-line bg-bg px-4 py-3 text-small text-fg"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_en} — {b.city_en ?? b.code}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {formError ? (
            <p
              role="alert"
              data-testid="checkout-error"
              className="border border-line p-4 text-small text-fg"
            >
              {formError}
            </p>
          ) : null}
        </div>

        <aside className="border border-line p-6">
          <h2 className="text-caption uppercase tracking-widest text-muted">Order</h2>
          <ul className="mt-4 space-y-3 text-small">
            {lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-3">
                <span className="text-muted">
                  {l.productName} × {l.qty}
                </span>
                <span className="tabular-nums">{formatPrice(l.unitPrice * l.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex justify-between border-t border-line pt-4 text-body font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatPrice(subtotal)}</span>
          </div>

          <button
            type="submit"
            data-testid="place-order"
            disabled={submitting}
            className="mt-8 w-full border border-fg bg-fg px-6 py-4 text-small font-medium uppercase tracking-widest text-bg disabled:opacity-50"
          >
            {submitting ? "Placing order…" : "Place order via WhatsApp"}
          </button>
          <p className="mt-3 text-caption text-muted">
            The order is reserved immediately; WhatsApp confirms the delivery details.
          </p>
        </aside>
      </form>
    </div>
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  error,
  placeholder,
  multiline,
  inputMode,
  autoComplete,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  multiline?: boolean;
  inputMode?: "tel" | "text";
  autoComplete?: string;
}) {
  const id = `field-${name}`;
  const describedBy = error ? `${id}-error` : undefined;

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-caption uppercase tracking-widest text-muted">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete={autoComplete}
          className="w-full border border-line bg-bg px-4 py-3 text-small text-fg"
        />
      ) : (
        <input
          id={id}
          name={name}
          type={inputMode === "tel" ? "tel" : "text"}
          inputMode={inputMode}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete={autoComplete}
          className="w-full border border-line bg-bg px-4 py-3 text-small text-fg"
        />
      )}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-2 text-caption text-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
