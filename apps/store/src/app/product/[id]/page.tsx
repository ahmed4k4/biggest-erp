import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StoreHeader } from "@/components/store-header";
import { StoreFooter } from "@/components/store-footer";
import { ProductPurchase } from "@/components/product-purchase";
import { getModels, getProduct } from "@/lib/api";

/**
 * Product page.
 *
 * ## Static export
 *
 * `output: "export"` has no request-time server, so every dynamic route must declare
 * its paths up front. `generateStaticParams` lists the current catalogue; a product
 * added later is reachable through the category grid (which is a client island) but
 * will 404 as a *page* until the site is rebuilt. That is the honest trade of a
 * static storefront (D-75) and is called out here rather than hidden.
 */
export async function generateStaticParams(): Promise<{ id: string }[]> {
  try {
    const page = await getModels({ limit: 60 });
    return page.models.map((m) => ({ id: m.id }));
  } catch {
    // A build without a reachable API must still produce a site: an empty list
    // yields no product pages, and the build reports that rather than crashing.
    return [];
  }
}

// NOTE: `dynamicParams = false` is deliberately NOT set — see the category page.

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const p = await getProduct(id);
    const title = p.name_en;
    const description =
      p.description_en ?? `${p.name_en} — ${p.category_name_en}. Available at our stores in Egypt.`;
    return {
      title,
      description,
      alternates: { canonical: `/product/${id}/` },
      openGraph: {
        title,
        description,
        type: "website",
        images: p.images[0] ? [{ url: p.images[0].key }] : undefined,
      },
    };
  } catch {
    return { title: "Product" };
  }
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let product;
  try {
    product = await getProduct(id);
  } catch {
    notFound();
  }
  if (!product) notFound();

  return (
    <>
      <StoreHeader />
      <main id="main" className="container-page py-10 lg:py-16">
        <nav aria-label="Breadcrumb" className="mb-8 text-caption text-muted">
          <Link href="/" className="hover:text-fg">
            Home
          </Link>
          <span aria-hidden> / </span>
          <Link href={`/category/${product.category_slug}`} className="hover:text-fg">
            {product.category_name_en}
          </Link>
        </nav>

        <ProductPurchase product={product} />
      </main>
      <StoreFooter />
    </>
  );
}
