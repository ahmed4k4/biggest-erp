import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StoreHeader } from "@/components/store-header";
import { StoreFooter } from "@/components/store-footer";
import { ProductGrid } from "@/components/product-grid";
import { getCategories, getModels, type Category, type ProductSummary } from "@/lib/api";

/**
 * Category page.
 *
 * Prerendered per slug at build time, with a client island that refreshes stock and
 * applies the size/colour filters instantly (D-75).
 */
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  try {
    const categories = await getCategories();
    return categories.map((c) => ({ slug: c.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const categories = await getCategories();
    const category = categories.find((c) => c.slug === slug);
    if (category) {
      const title = category.name_en;
      const description = `${category.name_ar} — ${category.model_count} pieces from the ${category.name_en} collection.`;
      return {
        title,
        description,
        alternates: { canonical: `/category/${slug}/` },
        openGraph: { title, description, type: "website" },
      };
    }
  } catch {
    /* fall through to the generic title */
  }
  return { title: "Collection" };
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  let categories: Category[];
  try {
    categories = await getCategories();
  } catch {
    categories = [];
  }
  const category = categories.find((c) => c.slug === slug);
  if (!category) notFound();

  // Build-time content: the grid's first page is inlined into the static HTML, then
  // the island re-fetches in the browser. A build without an API still renders the
  // heading and the island's own fetch.
  let initialModels: ProductSummary[] = [];
  try {
    const page = await getModels({ categoryId: category.id, limit: 24 });
    initialModels = page.models;
  } catch {
    initialModels = [];
  }

  return (
    <>
      <StoreHeader />
      <main id="main" className="container-page py-10 lg:py-16">
        <nav aria-label="Breadcrumb" className="mb-6 text-caption text-muted">
          <Link href="/" className="hover:text-fg">
            Home
          </Link>
          <span aria-hidden> / </span>
          <span>{category.name_en}</span>
        </nav>

        <header className="mb-10">
          <h1 className="text-display font-semibold leading-none">{category.name_en}</h1>
          <p className="mt-2 text-body text-muted">{category.name_ar}</p>
        </header>

        <ProductGrid
          categoryId={category.id}
          initialModels={initialModels}
          emptyMessage="This collection is being restocked."
        />

        <nav aria-label="Other collections" className="mt-16 border-t border-line pt-8">
          <ul className="flex flex-wrap gap-3">
            {categories
              .filter((c) => c.slug !== slug)
              .map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/category/${c.slug}`}
                    className="border border-line px-4 py-2 text-small text-muted hover:border-fg hover:text-fg"
                  >
                    {c.name_en}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      </main>
      <StoreFooter />
    </>
  );
}
