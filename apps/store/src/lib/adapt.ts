/**
 * Adapter: API model -> the storefront's display product.
 *
 * The Phase-1 components (`ProductCard`, `ProductRail`, the design page) are built
 * against `DisplayProduct`. Those components are the design system and are not being
 * rewritten, so real data is mapped *into* their shape here. One adapter, one place
 * where an API field becomes a card field.
 *
 * ## Deliberate differences from the mock
 *
 * - `tone` is derived from the model id, not chosen: the photography pipeline does
 *   not exist yet, and a solid editorial block keyed on the id is stable across
 *   reloads and renders identically in a screenshot test.
 * - `soldOut` comes from the API's `in_stock`, which is computed from the inventory
 *   ledger — not from a hand-set flag.
 * - Prices are converted from piastres to whole pounds here, because the card
 *   formats `price` as pounds.
 */
import type { Category, Size } from "@biggest/core";
import type { DisplayColorway, DisplayProduct } from "@/lib/display";
import type { Category as ApiCategory, ProductDetail, ProductSummary } from "@/lib/api";

const TONES: DisplayProduct["tone"][] = ["ink", "sand", "paper", "line"];

/** A stable tone per product: the same model is the same colour on every render. */
function toneFor(id: string): DisplayProduct["tone"] {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) % 997;
  return TONES[hash % TONES.length]!;
}

/** The store's category vocabulary is fixed in `@biggest/core`; map by slug. */
function coreCategory(slug: string): Category {
  const known: Category[] = ["tailoring", "shirts", "outerwear", "trousers", "accessories"];
  const match = known.find((c) => slug.toLowerCase().includes(c));
  // "suits" is the store's word for the core vocabulary's "tailoring".
  if (slug.toLowerCase().includes("suit")) return "tailoring";
  return match ?? "tailoring";
}

function toSizes(detail: ProductDetail | undefined): Size[] {
  if (!detail) return ["M"];
  const seen = new Set<string>();
  const sizes: Size[] = [];
  for (const v of detail.variants) {
    const value = v.size_name_en as Size;
    if (!seen.has(value)) {
      seen.add(value);
      sizes.push(value);
    }
  }
  return sizes.length > 0 ? sizes : ["M"];
}

function toColorways(detail: ProductDetail | undefined): DisplayColorway[] {
  if (!detail) return [];
  const seen = new Map<string, DisplayColorway>();
  for (const v of detail.variants) {
    if (seen.has(v.color_id)) continue;
    seen.set(v.color_id, {
      key: v.color_code,
      nameAr: v.color_name_ar,
      nameEn: v.color_name_en,
      hex: v.color_hex || "#101014",
    });
  }
  return [...seen.values()];
}

/** API model (list row, optionally with detail) -> the card's product shape. */
export function toDisplayProduct(
  model: ProductSummary,
  category: ApiCategory | undefined,
  detail?: ProductDetail,
): DisplayProduct {
  const slug = category?.slug ?? "collection";
  return {
    id: model.id,
    slug: model.id,
    nameAr: model.name_ar,
    nameEn: model.name_en,
    category: coreCategory(slug),
    categoryAr: category?.name_ar ?? "",
    categoryEn: category?.name_en ?? "Collection",
    // Piastres -> whole pounds for display; the API is the authority on the amount.
    price: Math.round(model.sale_price / 100),
    tone: toneFor(model.id),
    sizes: toSizes(detail),
    colorways: toColorways(detail),
    isNew: true,
    soldOut: !model.in_stock,
    lowStock: false,
    noteAr: detail?.description_ar ?? "",
    noteEn: detail?.description_en ?? (category?.name_en ?? "Collection") + " — new season",
  };
}

/** The same adapter for a fully-loaded detail page. */
export function toDisplayProductFromDetail(
  detail: ProductDetail,
  categories: ApiCategory[],
): DisplayProduct {
  const category = categories.find((c) => c.id === detail.category_id);
  return toDisplayProduct(
    {
      ...detail,
      hero_image_key: detail.images[0]?.key ?? null,
      variant_count: detail.variants.length,
      in_stock: detail.variants.some((v) => v.available),
    },
    category,
    detail,
  );
}
