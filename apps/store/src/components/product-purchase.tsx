"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { formatPrice, useCart } from "@/store/cart";
import { imageUrl, type ProductDetail } from "@/lib/api";
import { trackAddToCart, trackViewContent } from "@/lib/pixel";
import { useEffect } from "react";

/**
 * The product page's interactive half.
 *
 * Static shell, live behaviour: the page is exported as HTML at build time, and this
 * island owns the variant choice and the add-to-cart. `unavailable` comes from the
 * API per variant, so a sold-out size is disabled rather than hidden — the shopper
 * needs to see that their size exists and is gone.
 */
export function ProductPurchase({ product }: { product: ProductDetail }) {
  const router = useRouter();
  const add = useCart((s) => s.add);

  const colors = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; hex: string }>();
    for (const v of product.variants) {
      if (!seen.has(v.color_id)) {
        seen.set(v.color_id, { id: v.color_id, name: v.color_name_en, hex: v.color_hex });
      }
    }
    return [...seen.values()];
  }, [product.variants]);

  const [colorId, setColorId] = useState<string | null>(colors[0]?.id ?? null);

  const sizes = useMemo(
    () => product.variants.filter((v) => v.color_id === colorId),
    [product.variants, colorId],
  );

  const [variantId, setVariantId] = useState<string | null>(null);
  const selected = product.variants.find((v) => v.id === variantId) ?? null;
  const allSoldOut = product.variants.every((v) => !v.available);

  useEffect(() => {
    trackViewContent({
      content_ids: [product.id],
      content_name: product.name_en,
      value: product.sale_price / 100,
      currency: "EGP",
    });
  }, [product.id, product.name_en, product.sale_price]);

  function onAdd() {
    if (!selected || !selected.available) return;
    add({
      variantId: selected.id,
      productId: product.id,
      productName: product.name_en,
      productSlug: product.id,
      colorName: selected.color_name_en,
      colorHex: selected.color_hex,
      sizeName: selected.size_name_en,
      sku: selected.sku,
      unitPrice: product.sale_price,
      imageUrl: imageUrl(product.images[0]?.key ?? null),
    });
    trackAddToCart({
      content_ids: [product.id],
      content_name: product.name_en,
      value: product.sale_price / 100,
      currency: "EGP",
      contents: [{ id: selected.sku, quantity: 1 }],
    });
    router.push("/cart");
  }

  const hero = imageUrl(product.images[0]?.key ?? null);

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <div className="space-y-px bg-line">
        {hero ? (
          <div className="relative aspect-[3/4] bg-surface">
            <Image
              src={hero}
              alt={product.images[0]?.alt_en ?? product.name_en}
              fill
              sizes="(min-width: 1024px) 50vw, 100vw"
              className="object-cover"
              priority
            />
          </div>
        ) : (
          <div
            className="flex aspect-[3/4] items-end bg-ink p-6"
            role="img"
            aria-label={product.name_en}
          >
            <span className="text-heading font-semibold text-bg">{product.name_en}</span>
          </div>
        )}
      </div>

      <div>
        <p className="text-caption uppercase tracking-widest text-muted">
          {product.category_name_en}
        </p>
        <h1 className="mt-2 text-display font-semibold leading-none">{product.name_en}</h1>
        <p className="mt-3 text-body text-muted">{product.name_ar}</p>

        <p data-testid="product-price" className="mt-6 text-heading font-semibold tabular-nums">
          {formatPrice(product.sale_price)}
        </p>

        {allSoldOut ? (
          <p
            data-testid="sold-out"
            className="mt-6 inline-block border border-line px-4 py-2 text-small text-muted"
          >
            Out of stock
          </p>
        ) : null}

        {colors.length > 1 ? (
          <fieldset className="mt-8">
            <legend className="mb-3 text-caption uppercase tracking-widest text-muted">
              Colour
            </legend>
            <div className="flex flex-wrap gap-2">
              {colors.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={colorId === c.id}
                  aria-label={c.name}
                  onClick={() => {
                    setColorId(c.id);
                    setVariantId(null);
                  }}
                  className={`inline-flex items-center gap-2 border px-3 py-2 text-caption ${
                    colorId === c.id ? "border-fg text-fg" : "border-line text-muted"
                  }`}
                >
                  <span
                    className="inline-block h-3 w-3 border border-line"
                    style={{ backgroundColor: c.hex }}
                    aria-hidden
                  />
                  {c.name}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <fieldset className="mt-8">
          <legend className="mb-3 text-caption uppercase tracking-widest text-muted">Size</legend>
          <div className="flex flex-wrap gap-2">
            {sizes.map((v) => (
              <button
                key={v.id}
                type="button"
                data-testid="size-option"
                disabled={!v.available}
                aria-pressed={variantId === v.id}
                onClick={() => setVariantId(v.id)}
                title={v.available ? undefined : "Out of stock"}
                className={`min-w-12 border px-3 py-2 text-small transition-colors ${
                  variantId === v.id
                    ? "border-fg bg-fg text-bg"
                    : v.available
                      ? "border-line text-fg hover:border-fg"
                      : "cursor-not-allowed border-line text-muted line-through opacity-50"
                }`}
              >
                {v.size_name_en}
              </button>
            ))}
          </div>
        </fieldset>

        <button
          type="button"
          data-testid="add-to-cart"
          onClick={onAdd}
          disabled={!selected || !selected.available}
          className="mt-10 w-full border border-fg bg-fg px-6 py-4 text-small font-medium uppercase tracking-widest text-bg transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        >
          {!selected ? "Select a size" : selected.available ? "Add to cart" : "Out of stock"}
        </button>

        {product.description_en ? (
          <p className="mt-8 max-w-prose text-small leading-relaxed text-muted">
            {product.description_en}
          </p>
        ) : null}
      </div>
    </div>
  );
}
