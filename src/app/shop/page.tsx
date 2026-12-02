import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { ShopOffersProvider } from "@/components/shop/ShopOffers";
import { getShopOffers } from "@/lib/supplier-offers";
import { HeroMessageCarousel } from "@/components/shop/HeroMessageCarousel";
import { rotatorDirections } from "@/lib/shop-rotator";
import { getShopBrands } from "@/lib/shop-seo";
import { absoluteUrl, SHOP_NAME } from "@/lib/site";
import type { ShopCatalogProduct } from "@/lib/shop-types";

const CategoryBrowser = dynamic(() => import("@/components/shop/CategoryBrowser").then((m) => ({ default: m.CategoryBrowser })));
const NewArrivalsRotator = dynamic(() => import("@/components/shop/NewArrivalsRotator").then((m) => ({ default: m.NewArrivalsRotator })));

export const metadata: Metadata = {
  title: "EMV — надёжные поставки запчастей для спецтехники",
  description:
    "EMV: больше, чем просто запчасти. Подбираем запчасти для погрузчиков, экскаваторов, складской, дорожной и сельскохозяйственной техники. В наличии на складе в Санкт-Петербурге, доставка по России.",
  alternates: { canonical: "/shop" },
};

const CATALOG_SELECT = {
  id: true,
  sku: true,
  name: true,
  slug: true,
  price: true,
  stock: true,
  partnerStock: true,
  brand: true,
  categoryId: true,
  newArrivalAt: true,
} satisfies Record<keyof ShopCatalogProduct, true>;

const POPULAR_CATEGORY_SLUGS = [
  "pin",
  "engine",
  "filters",
  "brake",
  "bearings",
  "seals",
  "radiators",
  "transmission",
  "belts",
  "drive",
];

const POPULAR_BRAND_NAMES = [
  "TOYOTA",
  "HYUNDAI",
  "CATERPILLAR",
  "VOLVO",
  "JUNGHEINRICH",
  "SANY",
  "SDLG",
  "KOMATSU",
  "BOBCAT",
  "HANGCHA",
];

export default async function ShopHomePage() {
  const [categories, rotatorProducts, brands] = await Promise.all([
    prisma.category.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: { _count: { select: { products: { where: { isActive: true } } } } },
    }),
    prisma.product.findMany({
      where: { isActive: true },
      select: CATALOG_SELECT,
      orderBy: { newArrivalAt: "desc" },
      take: 200,
    }),
    getShopBrands(),
  ]);

  const browserCategories = categories.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    count: c._count.products,
  }));

  const catalogProducts = rotatorProducts as unknown as ShopCatalogProduct[];
  const rotatorDirectionsData = rotatorDirections(catalogProducts, { maxItems: 50 });
  const rotatorProductIds = catalogProducts.map((p) => p.id);
  const offers = await getShopOffers(rotatorProductIds);

  const popularCategories = browserCategories.filter((c) => POPULAR_CATEGORY_SLUGS.includes(c.slug)).slice(0, 10);
  const popularBrands = brands
    .filter((b) => POPULAR_BRAND_NAMES.includes(b.name.toUpperCase()))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SHOP_NAME,
    url: absoluteUrl("/shop"),
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: absoluteUrl("/shop/search?q={search_term_string}"),
      },
      "query-input": "required name=search_term_string",
    },
  };

  const videoLd = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: "EMV — запчасти для спецтехники",
    description:
      "Каталог запчастей для погрузчиков, экскаваторов, складской, дорожной и сельскохозяйственной техники. Доставка по России.",
    thumbnailUrl: [
      absoluteUrl("/videos/posters/splash-intro-poster-1920.webp"),
      absoluteUrl("/videos/splash-intro-poster.jpg"),
    ],
    contentUrl: absoluteUrl("/videos/shop-hero-reel.mp4"),
    embedUrl: absoluteUrl("/shop"),
    uploadDate: "2026-11-18",
    publisher: {
      "@type": "Organization",
      name: SHOP_NAME,
      logo: absoluteUrl("/logo.svg"),
    },
  };

  const itemListLd = (title: string, items: { name: string; url: string }[]) => ({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: title,
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  });

  const popularCategoriesLd = itemListLd(
    "Популярные категории",
    popularCategories.map((c) => ({ name: c.name, url: absoluteUrl(`/shop/categories/${c.slug}`) })),
  );
  const popularBrandsLd = itemListLd(
    "Популярные бренды",
    popularBrands.map((b) => ({ name: b.name, url: absoluteUrl(`/shop/brands/${b.slug}`) })),
  );

  return (
    <ShopOffersProvider offers={offers}>
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteLd).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(videoLd).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(popularCategoriesLd).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(popularBrandsLd).replace(/</g, "\\u003c") }}
        />
        <section className="relative overflow-hidden">
          <picture>
            <source
              srcSet="/videos/posters/splash-intro-poster-640.webp 640w, /videos/posters/splash-intro-poster-1280.webp 1280w, /videos/posters/splash-intro-poster-1920.webp 1920w"
              sizes="100vw"
              type="image/webp"
            />
            <img
              src="/videos/splash-intro-poster.jpg"
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              fetchPriority="high"
              decoding="async"
              sizes="100vw"
              srcSet="/videos/splash-intro-poster.jpg 1920w"
            />
          </picture>
          <video
            className="absolute inset-0 h-full w-full object-cover"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
          >
            <source src="/videos/shop-hero-reel-mobile.mp4" media="(max-width: 768px)" />
            <source src="/videos/shop-hero-reel.mp4" />
          </video>
          <div className="absolute inset-0 bg-black/55" />

          <div className="relative mx-auto flex min-h-[220px] max-w-6xl items-center px-4 pb-12 pt-36 sm:min-h-[240px] sm:px-6 sm:pb-16 sm:pt-32">
            <HeroMessageCarousel />
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
          <div className="mb-8 text-center sm:text-left">
            <h1 className="text-2xl font-bold sm:text-3xl">EMV — надёжные поставки запчастей для спецтехники</h1>
            <p className="mt-3 max-w-3xl text-foreground/70">
              EMV: больше, чем просто запчасти. Мы обеспечиваем бесперебойную работу вашей спецтехники.
              Наши специалисты проверяют совместимость деталей, подбирают аналоги с учётом условий
              эксплуатации и сопровождают заказ от заявки до приёмки. В наличии — востребованные позиции,
              под заказ — редкие комплектующие.
            </p>
            <p className="mt-3 max-w-3xl text-foreground/70">
              EMV: запчасти для спецтехники — быстро, точно, надёжно. Подберём и доставим по всей России.
            </p>
          </div>

          {popularCategories.length > 0 && (
            <details className="mb-6 group">
              <summary className="mb-3 cursor-pointer list-none text-lg font-semibold transition-colors hover:text-green-400">
                <span className="mr-2 inline-block transition-transform group-open:rotate-90">▶</span>
                Популярные категории
              </summary>
              <div className="flex flex-wrap gap-2">
                {popularCategories.map((c) => (
                  <Link
                    key={c.id}
                    href={`/shop/categories/${c.slug}`}
                    className="rounded-full border border-foreground/20 px-4 py-2 text-sm transition-colors hover:border-green-400 hover:bg-green-400/10"
                  >
                    {c.name} <span className="text-foreground/50">({c.count})</span>
                  </Link>
                ))}
              </div>
            </details>
          )}

          {popularBrands.length > 0 && (
            <details className="mb-6 group">
              <summary className="mb-3 cursor-pointer list-none text-lg font-semibold transition-colors hover:text-green-400">
                <span className="mr-2 inline-block transition-transform group-open:rotate-90">▶</span>
                Популярные бренды
              </summary>
              <div className="flex flex-wrap gap-2">
                {popularBrands.map((b) => (
                  <Link
                    key={b.slug}
                    href={`/shop/brands/${b.slug}`}
                    className="rounded-full border border-foreground/20 px-4 py-2 text-sm transition-colors hover:border-green-400 hover:bg-green-400/10"
                  >
                    {b.name} <span className="text-foreground/50">({b.count})</span>
                  </Link>
                ))}
              </div>
            </details>
          )}
        </section>

        <section className="mx-auto max-w-6xl px-4 pt-2 sm:px-6">
          <CategoryBrowser categories={browserCategories} />
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-16 pt-4 sm:px-6">
          <NewArrivalsRotator directions={rotatorDirectionsData} />
        </section>
      </>
    </ShopOffersProvider>
  );
}
