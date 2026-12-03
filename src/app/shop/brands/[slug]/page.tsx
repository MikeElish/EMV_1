import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ProductSearchGrid } from "@/components/shop/ProductSearchGrid";
import { ShopLink } from "@/components/shop/ShopLink";
import { ShopOffersProvider } from "@/components/shop/ShopOffers";
import { getShopOffers } from "@/lib/supplier-offers";
import { brandNamesForSlug } from "@/lib/shop-seo";
import { absoluteUrl, positions, SHOP_CITY_IN, SHOP_NAME } from "@/lib/site";

// One query for the page and its <head>.
const getBrand = cache(async (slug: string) => {
  const brand = await prisma.brand.findUnique({ where: { slug } });
  if (!brand || !brand.isActive) return null;
  const products = await prisma.product.findMany({
    where: { isActive: true, brand: brand.name, category: { isActive: true } },
    include: { category: true },
    orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
  });
  if (products.length === 0) return null;
  return { ...brand, products };
});

/** «Фильтры» → «фильтры» in a sentence; «ДВС» stays as it is. */
const lowerFirst = (name: string) =>
  name
    .split(" / ")
    .map((word) => (/^.\p{Lu}/u.test(word) ? word : word[0].toLowerCase() + word.slice(1)))
    .join(" / ");

export async function generateMetadata({ params }: PageProps<"/shop/brands/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const brand = await getBrand(slug);
  if (!brand) return {};
  const categories = [...new Set(brand.products.map((p) => lowerFirst(p.category.name)))].slice(0, 5).join(", ");
  const title = brand.metaTitle?.trim() || `Запчасти ${brand.name} — купить ${SHOP_CITY_IN}`;
  const description =
    brand.metaDescription?.trim() ||
    `Запчасти для техники ${brand.name}: ${positions(brand.products.length)} — ${categories}. Подбор по артикулу, прямые поставки, цены на сайте ${SHOP_NAME}.`;
  return {
    title,
    description,
    alternates: { canonical: `/shop/brands/${slug}` },
  };
}

export default async function BrandPage({ params }: PageProps<"/shop/brands/[slug]">) {
  const { slug } = await params;
  const brand = await getBrand(slug);
  if (!brand) notFound();

  const categories = new Map<string, { name: string; slug: string; count: number }>();
  for (const p of brand.products) {
    const c = categories.get(p.category.slug) ?? { name: p.category.name, slug: p.category.slug, count: 0 };
    c.count += 1;
    categories.set(p.category.slug, c);
  }

  const { products } = brand;
  const offers = await getShopOffers(products.map((p) => p.id));

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Каталог", item: absoluteUrl("/shop") },
      { "@type": "ListItem", position: 2, name: "Бренды", item: absoluteUrl("/shop/brands") },
      { "@type": "ListItem", position: 3, name: brand.name, item: absoluteUrl(`/shop/brands/${slug}`) },
    ],
  };

  const categoryList = [...categories.values()];
  const itemListLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Категории запчастей ${brand.name}`,
    itemListElement: categoryList.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: absoluteUrl(`/shop/categories/${c.slug}?brand=${encodeURIComponent(brand.name)}`),
    })),
  };

  return (
    <ShopOffersProvider offers={offers}>
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd).replace(/</g, "\\u003c") }}
        />
        <nav className="text-sm text-foreground/50">
          <Link href="/shop" className="hover:underline">
            Каталог
          </Link>
          {" / "}
          <ShopLink href="/shop/brands" className="hover:underline">
            Бренды
          </ShopLink>
        </nav>
        <h1 className="mt-4 text-3xl font-bold">{brand.h1?.trim() || `Запчасти ${brand.name}`}</h1>
        {brand.description?.trim() ? (
          <p className="mt-3 max-w-2xl text-foreground/70">{brand.description.trim()}</p>
        ) : (
          <p className="mt-3 max-w-2xl text-foreground/70">
            {positions(products.length)} для техники {brand.name}. Если нужной детали нет в списке — найдите её по артикулу
            в поиске или напишите нам, подберём и привезём под заказ.
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-2 text-sm">
          {[...categories.values()].map((c) => (
            <ShopLink
              key={c.slug}
              href={`/shop/categories/${c.slug}?brand=${encodeURIComponent(brand.name)}`}
              className="rounded-full border border-foreground/15 px-3 py-1 text-foreground/70 hover:border-foreground/40 hover:text-foreground"
            >
              {c.name} <span className="text-foreground/40">{c.count}</span>
            </ShopLink>
          ))}
        </div>

        <div className="mt-8">
          <ProductSearchGrid products={products} />
        </div>
      </section>
    </ShopOffersProvider>
  );
}
