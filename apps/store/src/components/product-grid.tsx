"use client";

import { useEffect, useMemo, useState } from "react";
import { ProductCard } from "@/components/product-card";
import { getCategories, getModels, type Category, type ProductSummary } from "@/lib/api";
import { toDisplayProduct } from "@/lib/adapt";
import type { MockProduct } from "@/data/mock-products";

/**
 * A product grid that survives a static export and still shows live stock.
 *
 * ## Why this is a client island
 *
 * B2 (D-75): the storefront is `output: "export"`, so there is no server to
 * regenerate a page. The shell is prerendered at build time from an empty list; this
 * component then fetches the catalogue in the browser and renders it. The result is
 * the same fast first paint as a static page, with data that is never staler than
 * the moment the shopper opened it — and, unlike ISR, it does not need a redeploy to
 * reflect a sold-out size.
 *
 * ## Filters are client-side
 *
 * `filters` narrow an already-loaded page, so size/colour chips respond instantly
 * with no round trip. The category filter re-queries, because the API pages by
 * category and a client-side narrowing of one page would lie about the total.
 */
export interface GridFilters {
  size?: string | null;
  color?: string | null;
}

export function ProductGrid({
  initialModels = [],
  categoryId = null,
  search = null,
  limit = 24,
  heading,
  emptyMessage = "Nothing in this collection yet.",
}: {
  initialModels?: ProductSummary[];
  categoryId?: string | null;
  search?: string | null;
  limit?: number;
  heading?: string;
  emptyMessage?: string;
}) {
  const [models, setModels] = useState<ProductSummary[]>(initialModels);
  const [categories, setCategories] = useState<Category[]>([]);
  const [filter, setFilter] = useState<GridFilters>({});
  const [loading, setLoading] = useState(initialModels.length === 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [page, cats] = await Promise.all([
          getModels({ limit, categoryId, search }),
          getCategories(),
        ]);
        if (cancelled) return;
        setModels(page.models);
        setCategories(cats);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load products.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [categoryId, search, limit]);

  const display = useMemo<MockProduct[]>(() => {
    return models
      .map((m) =>
        toDisplayProduct(
          m,
          categories.find((c) => c.id === m.category_id),
        ),
      )
      .filter((p) => (filter.size ? p.sizes.includes(filter.size as never) : true))
      .filter((p) =>
        filter.color
          ? p.colorways.some((c) => c.nameEn === filter.color || c.key === filter.color)
          : true,
      );
  }, [models, categories, filter]);

  const sizeOptions = useMemo(() => {
    const all = new Set<string>();
    for (const p of display) for (const s of p.sizes) all.add(s);
    return [...all];
  }, [display]);

  const colorOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of display) for (const c of p.colorways) seen.set(c.nameEn, c.hex);
    return [...seen.entries()];
  }, [display]);

  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="aspect-[3/4] animate-pulse bg-surface" aria-hidden />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <p role="alert" className="border border-line p-6 text-small text-muted">
        {error}
      </p>
    );
  }

  return (
    <section aria-labelledby="grid-heading">
      {heading ? (
        <h2 id="grid-heading" className="mb-6 text-heading font-semibold">
          {heading}
        </h2>
      ) : null}

      {sizeOptions.length > 1 ? (
        <div
          className="mb-6 flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter by size"
        >
          <FilterChip
            active={!filter.size}
            onClick={() => setFilter((f) => ({ ...f, size: null }))}
          >
            All sizes
          </FilterChip>
          {sizeOptions.map((size) => (
            <FilterChip
              key={size}
              active={filter.size === size}
              onClick={() => setFilter((f) => ({ ...f, size: f.size === size ? null : size }))}
            >
              {size}
            </FilterChip>
          ))}
        </div>
      ) : null}

      {colorOptions.length > 1 ? (
        <div
          className="mb-8 flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter by colour"
        >
          <FilterChip
            active={!filter.color}
            onClick={() => setFilter((f) => ({ ...f, color: null }))}
          >
            All colours
          </FilterChip>
          {colorOptions.map(([name, hex]) => (
            <button
              key={name}
              type="button"
              onClick={() => setFilter((f) => ({ ...f, color: f.color === name ? null : name }))}
              aria-pressed={filter.color === name}
              className={`inline-flex items-center gap-2 border px-3 py-2 text-caption transition-colors ${
                filter.color === name
                  ? "border-fg text-fg"
                  : "border-line text-muted hover:border-fg"
              }`}
            >
              <span
                className="inline-block h-3 w-3 border border-line"
                style={{ backgroundColor: hex }}
                aria-hidden
              />
              {name}
            </button>
          ))}
        </div>
      ) : null}

      {display.length === 0 ? (
        <p className="border border-line p-8 text-small text-muted">{emptyMessage}</p>
      ) : (
        <div
          data-testid="product-grid"
          className="grid grid-cols-2 gap-px bg-line md:grid-cols-3 lg:grid-cols-4"
        >
          {display.map((product, index) => (
            <ProductCard key={product.id} product={product} index={index} />
          ))}
        </div>
      )}
    </section>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`border px-3 py-2 text-caption transition-colors ${
        active ? "border-fg bg-fg text-bg" : "border-line text-muted hover:border-fg hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}

/** A stable skeleton used while the first client fetch is in flight. */
export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-px bg-line md:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="aspect-[3/4] animate-pulse bg-surface" />
      ))}
    </div>
  );
}
