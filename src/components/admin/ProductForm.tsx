"use client";

import { useMemo, useState, type FormEvent } from "react";
import { BRANDS } from "@/content/brands";
import { SearchSelect } from "@/components/SearchSelect";
import type { ProductInput } from "@/lib/validators/product";
import type { ActionResult } from "@/actions/admin/products";
import type { Markups } from "@/lib/pricing";
import { ProductImagesField } from "@/components/admin/ProductImagesField";
import {
  ProductPricesPanel,
  SALE_KINDS,
  initialPrices,
  toKopecks,
  type OfferRow,
  type PricesState,
} from "@/components/admin/ProductPricesPanel";

type Category = { id: string; name: string };
type Supplier = { id: string; name: string; city: string | null; country: string | null; inn: string | null };
type Tab = "main" | "prices" | "seo";

const TAB_LABELS: Record<Tab, string> = { main: "Основное", prices: "Цены", seo: "SEO" };

function splitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ProductForm({
  categories,
  suppliers,
  markups,
  initial,
  initialPricing,
  offers = [],
  onSubmit,
  onChanges,
}: {
  categories: Category[];
  suppliers: Supplier[];
  markups: Markups;
  initial?: Partial<ProductInput> & {
    compatibleWithText?: string;
    images?: string[];
  };
  initialPricing?: Parameters<typeof initialPrices>[1];
  /** Supplier offers of an existing card (view only, one is picked for the site). */
  offers?: OfferRow[];
  onSubmit: (input: ProductInput) => Promise<ActionResult>;
  /** Called with true when any field is filled or edited (new product only). */
  onChanges?: (hasChanges: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [tab, setTab] = useState<Tab>("main");
  const [prices, setPrices] = useState<PricesState>(() => initialPrices(markups, initialPricing, offers));
  const [brand, setBrand] = useState(initial?.brand ?? "");
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const categoryOptions = useMemo(() => categories.map((c) => ({ value: c.id, label: c.name })), [categories]);

  // The brand directory, plus the card's own brand if it isn't in it.
  const initialBrand = initial?.brand;
  const brandOptions = useMemo(() => {
    const names = initialBrand && !BRANDS.includes(initialBrand) ? [initialBrand, ...BRANDS] : BRANDS;
    return names.map((b) => ({ value: b, label: b }));
  }, [initialBrand]);

  function failOnPrices(message: string) {
    setError(message);
    setTab("prices");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!categoryId) {
      setError("Выберите категорию");
      setTab("main");
      return;
    }

    const formData = new FormData(event.currentTarget);
    // An inactive product (e.g. imported from 1С, still being sorted out) can
    // be saved without prices; they are required once it goes on sale.
    const active = formData.get("isActive") === "on";

    const purchasePrice = prices.noOffer ? 0 : (toKopecks(prices.purchaseRub) ?? (active ? null : 0));
    if (purchasePrice === null || (!prices.noOffer && active && purchasePrice <= 0)) return failOnPrices("Укажите закупочную цену");
    const sale = {} as Record<(typeof SALE_KINDS)[number]["kind"], number>;
    for (const { kind, label } of SALE_KINDS) {
      const value = prices.noOffer ? 0 : (toKopecks(prices.sale[kind].rub) ?? (active ? null : 0));
      if (value === null) return failOnPrices(`Укажите цену: ${label.toLowerCase()}`);
      sale[kind] = value;
    }

    setSubmitting(true);

    const input: ProductInput = {
      sku: String(formData.get("sku") ?? ""),
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? "") || undefined,
      metaTitle: String(formData.get("metaTitle") ?? "") || undefined,
      metaDescription: String(formData.get("metaDescription") ?? "") || undefined,
      h1: String(formData.get("h1") ?? "") || undefined,
      price: sale.wholesale,
      purchasePrice,
      retailPrice: sale.retail,
      dealerPrice: sale.dealer,
      supplierId: prices.supplierId || undefined,
      noOffer: prices.noOffer,
      deliveryDays: prices.deliveryDays ? Number(prices.deliveryDays) : undefined,
      quality: prices.quality.trim() || undefined,
      selectedOfferId: prices.selectedOfferId || undefined,
      stock: Number(formData.get("stock") ?? 0),
      categoryId,
      brand: brand || undefined,
      machineType: String(formData.get("machineType") ?? "") || undefined,
      compatibleWith: splitList(String(formData.get("compatibleWith") ?? "")),
      images,
      isActive: active,
    };

    // on success, onSubmit redirects server-side and this call never resolves
    const result = await onSubmit(input);

    setSubmitting(false);
    if (!result.ok) {
      if (result.error.includes("«Цены»")) failOnPrices(result.error);
      else setError(result.error);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      onChange={() => onChanges?.(true)}
      // A required field on the hidden tab would otherwise block submit
      // silently -- jump to the tab that holds it.
      onInvalidCapture={(e) => {
        const panel = (e.target as HTMLElement).closest("[data-tab]");
        if (panel) setTab(panel.getAttribute("data-tab") as Tab);
      }}
      className="mt-6 max-w-xl"
    >
      <div className="flex gap-4 border-b border-foreground/10">
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition-colors ${
              tab === t ? "border-foreground text-foreground" : "border-transparent text-foreground/50 hover:text-foreground"
            }`}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      <div data-tab="prices" className={tab === "prices" ? "mt-4" : "hidden"}>
        <ProductPricesPanel
          value={prices}
          onChange={(value) => {
            setPrices(value);
            onChanges?.(true);
          }}
          suppliers={suppliers}
          offers={offers}
        />
      </div>

      <div data-tab="seo" className={tab === "seo" ? "mt-4 space-y-4" : "hidden"}>
        <div>
          <label htmlFor="metaTitle" className="text-sm text-foreground/60">
            Meta title
          </label>
          <input
            id="metaTitle"
            name="metaTitle"
            defaultValue={initial?.metaTitle}
            placeholder="Если пусто — используется название товара"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>

        <div>
          <label htmlFor="metaDescription" className="text-sm text-foreground/60">
            Meta description
          </label>
          <textarea
            id="metaDescription"
            name="metaDescription"
            rows={3}
            defaultValue={initial?.metaDescription}
            placeholder="Если пусто — используется авто-описание"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>

        <div>
          <label htmlFor="h1" className="text-sm text-foreground/60">
            Заголовок H1
          </label>
          <input
            id="h1"
            name="h1"
            defaultValue={initial?.h1}
            placeholder="Если пусто — используется название товара"
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div data-tab="main" className={tab === "main" ? "mt-4 space-y-4" : "hidden"}>
      <div>
        <label htmlFor="sku" className="text-sm text-foreground/60">
          Артикул (SKU)
        </label>
        <input
          id="sku"
          name="sku"
          required
          defaultValue={initial?.sku}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      <div>
        <label htmlFor="name" className="text-sm text-foreground/60">
          Название
        </label>
        <input
          id="name"
          name="name"
          required
          defaultValue={initial?.name}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      <div>
        <label htmlFor="description" className="text-sm text-foreground/60">
          Описание
        </label>
        <textarea
          id="description"
          name="description"
          rows={3}
          defaultValue={initial?.description}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="stock" className="text-sm text-foreground/60">
            Остаток
          </label>
          <input
            id="stock"
            name="stock"
            type="number"
            min={0}
            required
            defaultValue={initial?.stock ?? 0}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="categoryId" className="text-sm text-foreground/60">
            Категория
          </label>
          <SearchSelect
            id="categoryId"
            value={categoryId}
            onChange={(value) => {
              setCategoryId(value);
              onChanges?.(true);
            }}
            options={categoryOptions}
            placeholder="Начните вводить категорию"
            className="mt-1"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="brand" className="text-sm text-foreground/60">
            Бренд
          </label>
          <SearchSelect
            id="brand"
            value={brand}
            onChange={(value) => {
              setBrand(value);
              onChanges?.(true);
            }}
            options={brandOptions}
            emptyLabel="— не указан —"
            placeholder="Начните вводить бренд"
            className="mt-1"
          />
        </div>
        <div>
          <label htmlFor="machineType" className="text-sm text-foreground/60">
            Тип техники
          </label>
          <input
            id="machineType"
            name="machineType"
            defaultValue={initial?.machineType}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div>
        <label htmlFor="compatibleWith" className="text-sm text-foreground/60">
          Совместимо с (через запятую)
        </label>
        <input
          id="compatibleWith"
          name="compatibleWith"
          defaultValue={initial?.compatibleWithText}
          placeholder="CAT 320, Komatsu PC200"
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      <ProductImagesField
        images={images}
        onChange={(value) => {
          setImages(value);
          onChanges?.(true);
        }}
      />

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={initial?.isActive ?? true}
        />
        Товар активен (виден в магазине)
      </label>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="mt-4 rounded-md bg-foreground px-6 py-2 font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Сохраняем..." : "Сохранить"}
      </button>
    </form>
  );
}
