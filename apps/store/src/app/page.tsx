import { Hero } from "@/components/hero";
import { CategoryStrip } from "@/components/category-strip";
import { ProductRail } from "@/components/product-rail";
import { Manifesto } from "@/components/manifesto";
import { StoreHeader } from "@/components/store-header";
import { StoreFooter } from "@/components/store-footer";

/**
 * Store home — temporary, but built as the real thing: the shell, the
 * hierarchy and the motion are final; only the data is mocked.
 *
 * Order is deliberate: identity (hero) → orientation (departments) →
 * product (rail) → belief (manifesto) → contact (footer).
 */
export default function HomePage() {
  return (
    <>
      <StoreHeader />
      <main id="main">
        <Hero />
        <CategoryStrip />
        <ProductRail />
        <Manifesto />
      </main>
      <StoreFooter />
    </>
  );
}
