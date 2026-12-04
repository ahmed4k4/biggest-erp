import { Hero } from "@/components/hero";
import { CategoryStrip } from "@/components/category-strip";
import { ProductRail } from "@/components/product-rail";
import { Manifesto } from "@/components/manifesto";
import { StoreHeader } from "@/components/store-header";
import { StoreFooter } from "@/components/store-footer";
import {
  getBranches,
  getCategories,
  getModels,
  type Branch,
  type Category,
  type ProductSummary,
} from "@/lib/api";

/**
 * Store home.
 *
 * Order is deliberate: identity (hero) → orientation (departments) → product (rail)
 * → belief (manifesto) → contact (footer).
 *
 * ## Static export
 *
 * `output: "export"` means no ISR, so the page is rendered ONCE at build time. The
 * catalogue is fetched here, server-side, so the HTML ships with real products and
 * real category links — which is what makes the first paint fast and the page
 * indexable. `ProductRail` then re-fetches on mount so stock and prices are current
 * without a redeploy (D-75).
 *
 * A build with no reachable API still succeeds: the helpers return an empty list and
 * the page renders its shell, the rail then loading in the browser.
 */
export default async function HomePage() {
  let categories: Category[] = [];
  let newArrivals: ProductSummary[] = [];
  let branches: Branch[] = [];

  try {
    const [cats, page, brs] = await Promise.all([
      getCategories(),
      getModels({ limit: 8 }),
      getBranches(),
    ]);
    categories = cats;
    newArrivals = page.models;
    branches = brs;
  } catch {
    // Deliberately swallowed: a static build must not fail because the API is down.
  }

  return (
    <>
      <StoreHeader />
      <main id="main">
        <Hero />
        <CategoryStrip categories={categories} />
        <ProductRail initialProducts={newArrivals} />
        <Manifesto branches={branches} />
      </main>
      <StoreFooter />
    </>
  );
}
