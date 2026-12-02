import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { absoluteUrl, positions, SHOP_CITY_IN, SHOP_NAME } from "@/lib/site";
import { ShopOffersProvider } from "@/components/shop/ShopOffers";
import { getShopOffers } from "@/lib/supplier-offers";
import { prisma } from "@/lib/prisma";
import { ProductSearchGrid } from "@/components/shop/ProductSearchGrid";
import { ShopLink } from "@/components/shop/ShopLink";

type Attributes = { machineType?: string } | null;

export async function generateMetadata({ params }: PageProps<"/shop/categories/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await prisma.category.findUnique({
    where: { slug },
    include: { _count: { select: { products: { where: { isActive: true } } } } },
  });
  if (!category || !category.isActive) return {};
  const productCount = positions(category._count.products);
  const title =
    category.metaTitle?.trim() ||
    `${category.name} для спецтехники — купить ${SHOP_CITY_IN}`;
  const description =
    category.metaDescription?.trim() ||
    `${category.name} для спецтехники: ${productCount} в каталоге ${SHOP_NAME}. Подбор по артикулу, прямые поставки от производителей, цены на сайте.`;
  return {
    title,
    description,
    // Brand / sort filters are the same page for the search engines.
    alternates: { canonical: `/shop/categories/${category.slug}` },
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: PageProps<"/shop/categories/[slug]">) {
  const { slug } = await params;
  const query = await searchParams;

  const category = await prisma.category.findUnique({ where: { slug } });
  if (!category || !category.isActive) notFound();

  const allProducts = await prisma.product.findMany({
    where: { categoryId: category.id, isActive: true },
    orderBy: { createdAt: "desc" },
  });

  const brand = typeof query.brand === "string" ? query.brand : undefined;
  const machineType = typeof query.machineType === "string" ? query.machineType : undefined;
  const sort = typeof query.sort === "string" ? query.sort : undefined;

  const brands = Array.from(
    new Set(allProducts.map((p) => p.brand).filter((b): b is string => !!b)),
  ).sort();
  const machineTypes = Array.from(
    new Set(
      allProducts
        .map((p) => (p.attributes as Attributes)?.machineType)
        .filter((m): m is string => !!m),
    ),
  ).sort();

  let products = allProducts.filter((p) => {
    if (brand && p.brand !== brand) return false;
    if (machineType && (p.attributes as Attributes)?.machineType !== machineType) return false;
    return true;
  });

  if (sort === "price_asc") products = [...products].sort((a, b) => a.price - b.price);
  if (sort === "price_desc") products = [...products].sort((a, b) => b.price - a.price);

  function filterHref(next: { brand?: string; machineType?: string; sort?: string }) {
    const params = new URLSearchParams();
    const merged = { brand, machineType, sort, ...next };
    if (merged.brand) params.set("brand", merged.brand);
    if (merged.machineType) params.set("machineType", merged.machineType);
    if (merged.sort) params.set("sort", merged.sort);
    const qs = params.toString();
    return `/shop/categories/${slug}${qs ? `?${qs}` : ""}`;
  }

  const offers = await getShopOffers(products.map((p) => p.id));

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Каталог", item: absoluteUrl("/shop") },
      { "@type": "ListItem", position: 2, name: category.name, item: absoluteUrl(`/shop/categories/${category.slug}`) },
    ],
  };

  const itemListLd =
    brands.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `Бренды в категории ${category.name}`,
          itemListElement: brands.map((b, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: b,
            item: absoluteUrl(`/shop/categories/${category.slug}?brand=${encodeURIComponent(b)}`),
          })),
        }
      : null;

  return (
    <ShopOffersProvider offers={offers}>
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-16">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd).replace(/</g, "\\u003c") }}
        />
        {itemListLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListLd).replace(/</g, "\\u003c") }}
          />
        )}
        <h1 className="text-3xl font-bold">{category.h1?.trim() || category.name}</h1>
        {category.description?.trim() && (
          <div className="mt-4 max-w-3xl text-foreground/80">{category.description.trim()}</div>
        )}

        <div className="mt-6 flex flex-wrap gap-6 text-sm">
          {brands.length > 0 && (
            <div>
              <span className="text-foreground/50">Бренд: </span>
              <ShopLink
                href={filterHref({ brand: undefined })}
                className={!brand ? "font-semibold underline" : "text-foreground/70"}
              >
                Все
              </ShopLink>
              {brands.map((b) => (
                <span key={b}>
                  {" · "}
                  <ShopLink
                    href={filterHref({ brand: b })}
                    className={brand === b ? "font-semibold underline" : "text-foreground/70"}
                  >
                    {b}
                  </ShopLink>
                </span>
              ))}
            </div>
          )}

          {machineTypes.length > 0 && (
            <div>
              <span className="text-foreground/50">Техника: </span>
              <ShopLink
                href={filterHref({ machineType: undefined })}
                className={!machineType ? "font-semibold underline" : "text-foreground/70"}
              >
                Все
              </ShopLink>
              {machineTypes.map((m) => (
                <span key={m}>
                  {" · "}
                  <ShopLink
                    href={filterHref({ machineType: m })}
                    className={machineType === m ? "font-semibold underline" : "text-foreground/70"}
                  >
                    {m}
                  </ShopLink>
                </span>
              ))}
            </div>
          )}

          <div className="ml-auto">
            <span className="text-foreground/50">Сортировка: </span>
            <ShopLink
              href={filterHref({ sort: undefined })}
              className={!sort ? "font-semibold underline" : "text-foreground/70"}
            >
              По умолчанию
            </ShopLink>
            {" · "}
            <ShopLink
              href={filterHref({ sort: "price_asc" })}
              className={sort === "price_asc" ? "font-semibold underline" : "text-foreground/70"}
            >
              Дешевле
            </ShopLink>
            {" · "}
            <ShopLink
              href={filterHref({ sort: "price_desc" })}
              className={sort === "price_desc" ? "font-semibold underline" : "text-foreground/70"}
            >
              Дороже
            </ShopLink>
          </div>
        </div>

        {products.length === 0 ? (
          <p className="mt-10 text-foreground/60">Нет товаров, подходящих под выбранные фильтры.</p>
        ) : (
          <div className="mt-8">
            <ProductSearchGrid products={products} />
          </div>
        )}
      </section>
    </ShopOffersProvider>
  );
}
