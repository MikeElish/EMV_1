"use client";

import { useEscape } from "@/lib/use-escape";
import { useEffect, useMemo, useRef, useState, useCallback, type WheelEvent } from "react";
import { ProductQuickViewModal } from "@/components/shop/ProductQuickViewModal";
import { RowOrderButton } from "@/components/shop/RowOrderButton";
import { OfferPrice, OffersDropdown, ShopOffersProvider, useProductOffers } from "@/components/shop/ShopOffers";
import { StockBadge } from "@/components/shop/StockBadge";
import { BRANDS } from "@/content/brands";
import type { ShopCatalogProduct } from "@/lib/shop-types";
import type { ShopOffer } from "@/lib/shop-offer";

export type BrowserCategory = {
  id: string;
  name: string;
  slug: string;
  count: number;
};

const ROW_HEIGHT = 52; // px -- two lines (name + sku)
const VISIBLE_PRODUCT_ROWS = 10;
const PRODUCT_AREA_HEIGHT = ROW_HEIGHT * VISIBLE_PRODUCT_ROWS;

// Design target for a category card's height -- the actual visible count is
// derived from this so the category frame always fills exactly the same
// height as the product list frame (see cardHeight/visibleCount below).
const NOMINAL_CARD_HEIGHT = 76;

type SortOption = "default" | "price_asc" | "price_desc" | "name_asc" | "name_desc" | "sku";

const SORT_LABELS: Record<SortOption, string> = {
  default: "По умолчанию",
  price_asc: "Дешевле",
  price_desc: "Дороже",
  name_asc: "А-Я",
  name_desc: "Я-А",
  sku: "Артикул",
};
const SORT_OPTIONS = Object.keys(SORT_LABELS) as SortOption[];

export function CategoryBrowser({ categories }: { categories: BrowserCategory[] }) {
  const [scrollIndex, setScrollIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortOption, setSortOption] = useState<SortOption>("default");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [quickViewProduct, setQuickViewProduct] = useState<ShopCatalogProduct | null>(null);

  const [brand, setBrand] = useState<string | null>(null);
  const [brandQuery, setBrandQuery] = useState("");
  const [brandMenuOpen, setBrandMenuOpen] = useState(false);
  const brandMenuRef = useRef<HTMLDivElement>(null);

  const [products, setProducts] = useState<ShopCatalogProduct[]>([]);
  const [offers, setOffers] = useState<Record<string, ShopOffer[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (!brandMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (brandMenuRef.current && !brandMenuRef.current.contains(e.target as Node)) {
        setBrandMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [brandMenuOpen]);

  useEscape(() => setSortMenuOpen(false), sortMenuOpen);
  useEscape(() => setBrandMenuOpen(false), brandMenuOpen);

  function selectBrand(next: string | null) {
    setBrand(next);
    setBrandQuery(next ?? "");
    setBrandMenuOpen(false);
  }

  const brandOptions = useMemo(() => {
    const q = brandQuery.trim().toLowerCase();
    if (!q || q === (brand ?? "").toLowerCase()) return BRANDS;
    return BRANDS.filter((b) => b.toLowerCase().includes(q));
  }, [brandQuery, brand]);

  const visibleCount = Math.max(
    1,
    Math.min(categories.length || 1, Math.round(PRODUCT_AREA_HEIGHT / NOMINAL_CARD_HEIGHT)),
  );
  const cardHeight = PRODUCT_AREA_HEIGHT / visibleCount;

  const maxScrollIndex = Math.max(0, categories.length - visibleCount);

  function scrollBy(delta: number) {
    const nextIndex = Math.min(maxScrollIndex, Math.max(0, scrollIndex + delta));
    const selectedIndex = categories.findIndex((category) => category.id === selectedId);
    if (selectedId && (selectedIndex < nextIndex || selectedIndex >= nextIndex + visibleCount)) {
      setSelectedId(null);
    }
    setScrollIndex(nextIndex);
  }

  function handleWheel(e: WheelEvent<HTMLDivElement>) {
    if (categories.length <= visibleCount) return;
    e.preventDefault();
    scrollBy(e.deltaY > 0 ? 1 : -1);
  }

  function toggleSelect(id: string) {
    setSelectedId((prev) => (prev === id ? null : id));
  }

  const hasActiveFilter = selectedId !== null || brand !== null;

  const fetchProducts = useCallback(
    async (params: { categoryId?: string; brand?: string; search?: string; sort: SortOption }) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams();
        if (params.categoryId) qs.set("categoryId", params.categoryId);
        if (params.brand) qs.set("brand", params.brand);
        if (params.search) qs.set("search", params.search);
        qs.set("sort", params.sort);
        const res = await fetch(`/api/shop/category-products?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Не удалось загрузить товары");
        const data = (await res.json()) as ShopCatalogProduct[];
        setProducts(data);
        if (data.length > 0) {
          const ids = data.map((p) => p.id).join(",");
          fetch(`/api/shop/offers?ids=${encodeURIComponent(ids)}`, { signal: controller.signal })
            .then((r) => (r.ok ? r.json() : {}))
            .then((o: Record<string, ShopOffer[]>) => {
              if (!controller.signal.aborted) setOffers(o);
            })
            .catch(() => {
              // Offers are optional for the list view.
            });
        } else {
          setOffers({});
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Ошибка загрузки");
        setProducts([]);
        setOffers({});
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Load products when filters change. Debounce the search input.
  useEffect(() => {
    if (!hasActiveFilter) {
      setProducts([]);
      setOffers({});
      return;
    }
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      fetchProducts({
        categoryId: selectedId ?? undefined,
        brand: brand ?? undefined,
        search: search.trim() || undefined,
        sort: sortOption,
      });
    }, search.trim() ? 300 : 0);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [hasActiveFilter, selectedId, brand, search, sortOption, fetchProducts]);

  return (
    <ShopOffersProvider offers={offers}>
      <div>
        <div className="mb-2 flex flex-col gap-6 sm:flex-row">
          <div className="flex items-center justify-between gap-3 sm:w-1/3">
            <h2 className="text-xl font-semibold">Каталог товаров</h2>

            <div ref={brandMenuRef} className="relative">
              <input
                type="text"
                value={brandQuery}
                onChange={(e) => {
                  const value = e.target.value;
                  setBrandQuery(value);
                  setBrandMenuOpen(true);
                  if (value !== brand) setBrand(null);
                }}
                onFocus={() => setBrandMenuOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && brandOptions.length > 0) {
                    selectBrand(brandOptions[0]);
                  } else if (e.key === "Escape" && brandMenuOpen) {
                    e.preventDefault();
                    setBrandMenuOpen(false);
                  }
                }}
                placeholder="Выбор бренда"
                aria-haspopup="listbox"
                aria-expanded={brandMenuOpen}
                className="w-36 rounded-md border border-foreground/20 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-foreground/50 sm:w-40"
              />

              <div
                role="listbox"
                className={`scroll-transparent absolute right-0 top-full z-20 mt-1 max-h-64 w-56 overflow-y-auto rounded-md border border-foreground/10 bg-transparent shadow-lg backdrop-blur-sm transition-all duration-150 ${
                  brandMenuOpen
                    ? "translate-y-0 opacity-100"
                    : "pointer-events-none -translate-y-1 opacity-0"
                }`}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={brand === null}
                  onClick={() => selectBrand(null)}
                  className={`block w-full px-3 py-2 text-left text-sm hover:bg-foreground/10 ${
                    brand === null ? "font-semibold" : ""
                  }`}
                >
                  Выбор бренда
                </button>
                {brandOptions.map((b) => (
                  <button
                    key={b}
                    type="button"
                    role="option"
                    aria-selected={brand === b}
                    onClick={() => selectBrand(b)}
                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-foreground/10 ${
                      brand === b ? "font-semibold" : ""
                    }`}
                  >
                    {b}
                  </button>
                ))}
                {brandOptions.length === 0 && (
                  <p className="px-3 py-2 text-sm text-foreground/40">Бренд не найден</p>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 sm:w-2/3">
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setSortMenuOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-foreground/20 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-foreground/50"
              >
                {SORT_LABELS[sortOption]}
                <span className="text-foreground/40">▾</span>
              </button>

              <div
                role="listbox"
                className={`absolute left-0 top-full z-20 mt-1 w-40 overflow-hidden rounded-md border border-foreground/10 bg-transparent shadow-lg backdrop-blur-sm transition-all duration-150 ${
                  sortMenuOpen
                    ? "translate-y-0 opacity-100"
                    : "pointer-events-none -translate-y-1 opacity-0"
                }`}
              >
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={opt === sortOption}
                    onClick={() => {
                      setSortOption(opt);
                      setSortMenuOpen(false);
                    }}
                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-foreground/10 ${
                      opt === sortOption ? "font-semibold" : ""
                    }`}
                  >
                    {SORT_LABELS[opt]}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по списку"
              className="min-w-0 flex-1 rounded-md border border-foreground/20 bg-transparent px-3 py-1.5 text-right text-sm outline-none focus:border-foreground/50 sm:w-56 sm:flex-none"
            />
          </div>
        </div>

        {/* Phones: the categories as a row of chips to swipe through. */}
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:hidden" role="group" aria-label="Категории">
          {categories.map((category) => {
            const isSelected = selectedId === category.id;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => toggleSelect(category.id)}
                aria-pressed={isSelected}
                className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm transition-colors ${
                  isSelected ? "border-green-400 bg-green-400/10 font-medium" : "border-foreground/20"
                }`}
              >
                {category.name} <span className="text-foreground/50">{category.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-6 sm:flex-row">
          <div className="hidden sm:block sm:w-1/3">
            <div
              onWheel={handleWheel}
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedId(null);
              }}
              className="relative overflow-hidden rounded-lg border border-foreground/10 bg-transparent"
              style={{ height: PRODUCT_AREA_HEIGHT }}
            >
              <div
                className="transition-transform duration-300 ease-out"
                style={{ transform: `translateY(-${scrollIndex * cardHeight}px)` }}
              >
                {categories.map((category) => {
                  const isSelected = selectedId === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => toggleSelect(category.id)}
                      style={{ height: cardHeight }}
                      className={`flex w-full flex-col items-start justify-center border-2 px-4 text-left transition-colors ${
                        isSelected
                          ? "border-green-400 bg-green-400/5"
                          : "border-transparent hover:bg-foreground/5"
                      }`}
                    >
                      <span className="font-medium">{category.name}</span>
                      <span className="text-xs text-foreground/50">{category.count} товаров</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {categories.length > visibleCount && (
              <div className="mt-2 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => scrollBy(-1)}
                  disabled={scrollIndex === 0}
                  aria-label="Прокрутить категории вверх"
                  className="rounded-full border border-foreground/10 px-3 py-1 text-foreground/30 transition-colors hover:text-foreground disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => scrollBy(1)}
                  disabled={scrollIndex === maxScrollIndex}
                  aria-label="Прокрутить категории вниз"
                  className="rounded-full border border-foreground/10 px-3 py-1 text-foreground/30 transition-colors hover:text-foreground disabled:opacity-30"
                >
                  ↓
                </button>
              </div>
            )}
          </div>

          <div className="sm:w-2/3">
            <div
              className="scroll-transparent overflow-y-auto rounded-lg border border-foreground/10 bg-transparent"
              style={{
                height: PRODUCT_AREA_HEIGHT,
                overscrollBehavior: "contain",
              }}
            >
              {!hasActiveFilter ? (
                <div className="flex h-full items-center justify-center">
                  <span className="animate-pulse text-foreground/40">Выберите категорию</span>
                </div>
              ) : loading ? (
                <div className="flex h-full items-center justify-center">
                  <span className="animate-pulse text-foreground/40">Загрузка...</span>
                </div>
              ) : error ? (
                <div className="flex h-full items-center justify-center">
                  <span className="text-red-400">{error}</span>
                </div>
              ) : products.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <span className="text-foreground/40">Товар отсутствует</span>
                </div>
              ) : (
                products.map((product) => (
                  <BrowserRow
                    key={product.id}
                    product={product}
                    onQuickView={() => setQuickViewProduct(product)}
                  />
                ))
              )}
            </div>
          </div>
        </div>

        {quickViewProduct && (
          <ProductQuickViewModal
            product={quickViewProduct}
            onRequestClose={() => setQuickViewProduct(null)}
          />
        )}
      </div>
    </ShopOffersProvider>
  );
}

/**
 * One product line: the name / article open the product card; with several
 * supplier offers the price reads «от …» and a click on it drops them down.
 */
function BrowserRow({ product, onQuickView }: { product: ShopCatalogProduct; onQuickView: () => void }) {
  const offers = useProductOffers(product.id);
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Phones: the name on its own line, stock / price / «Заказать» under it. */}
      <div
        style={{ minHeight: ROW_HEIGHT }}
        className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-foreground/10 px-3 py-2 text-sm last:border-b-0 hover:bg-foreground/5 sm:flex-nowrap sm:py-0 ${
          open ? "bg-foreground/5" : ""
        }`}
      >
        {/* Name / article: the quick view; a real link to the product page for
            search engines and Ctrl/middle click. */}
        <a
          href={`/shop/product/${product.slug}`}
          onClick={(e) => {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onQuickView();
          }}
          title="Открыть карточку товара"
          className="group w-full min-w-0 text-left sm:w-auto sm:flex-1"
        >
          <span className="line-clamp-2 group-hover:underline sm:block sm:truncate">{product.name}</span>
          <span className="block truncate text-xs text-foreground/40 group-hover:underline">{product.sku}</span>
        </a>
        {/* Stock / price: the offers drop down when there are several, else the card too. */}
        <button
          type="button"
          onClick={() => (offers ? setOpen((v) => !v) : onQuickView())}
          aria-expanded={offers ? open : undefined}
          title={offers ? "Предложения" : "Открыть карточку товара"}
          className="mr-auto flex shrink-0 items-center gap-3 text-left sm:mr-0"
        >
          <StockBadge product={product} size="xs" />
          <span className="shrink-0 text-right font-medium sm:w-28">
            <OfferPrice product={product} />
            {offers && <span className="ml-1 text-xs text-foreground/50">{open ? "▴" : "▾"}</span>}
          </span>
        </button>
        <RowOrderButton product={product} />
      </div>
      {open && offers && <OffersDropdown product={product} offers={offers} />}
    </>
  );
}
