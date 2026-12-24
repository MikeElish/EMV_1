"use client";

import { SearchSelect } from "@/components/SearchSelect";
import { FitWidth } from "@/components/FitWidth";
import { applyMarkup, markupOf, type Markups } from "@/lib/pricing";
import { rublesToKopecksRoundedUp } from "@/lib/money";
import { useRole } from "@/components/admin/AccessContext";

export type SaleKind = "retail" | "wholesale" | "dealer";
export type PriceField = { pct: string; rub: string };
export type PricesState = {
  supplierId: string;
  noOffer: boolean;
  purchaseRub: string;
  sale: Record<SaleKind, PriceField>;
  // First supplier offer (new product / no offers yet).
  deliveryDays: string;
  quality: string;
  // Card with offers: the one the site prices follow.
  selectedOfferId: string;
};

/** A supplier offer as shown in the card (view only). */
export type OfferRow = {
  id: string;
  supplierName: string | null;
  supplierCity: string | null;
  supplierCountry: string | null;
  price: number;
  deliveryDays: number | null;
  quality: string | null;
  noOffer: boolean;
  selected: boolean;
  updatedAt: Date;
};

export const QUALITY_SUGGESTIONS = ["Оригинал", "Аналог (OEM)", "Аналог", "Б/у", "TVH", "SRP"];

function supplierDisplayName(
  supplier: { name: string | null; city: string | null; country: string | null },
  role: string | null,
) {
  const privileged = ["OWNER", "ADMIN", "SUPPLIER", "ACCOUNTANT"].includes(role ?? "");
  if (privileged) return supplier.name ?? "—";
  return supplier.city ?? supplier.country ?? "—";
}

export const SALE_KINDS: { kind: SaleKind; label: string; hint?: string }[] = [
  { kind: "retail", label: "Розничная" },
  { kind: "wholesale", label: "Оптовая", hint: "показывается на сайте" },
  { kind: "dealer", label: "Дилерская" },
];

const MARKUP_KEY: Record<SaleKind, keyof Markups> = {
  retail: "retailMarkup",
  wholesale: "wholesaleMarkup",
  dealer: "dealerMarkup",
};

export function toKopecks(rub: string): number | null {
  const value = parseFloat(rub.replace(",", "."));
  return Number.isFinite(value) ? rublesToKopecksRoundedUp(value) : null;
}

function kopecksToRub(kopecks: number): string {
  return (kopecks / 100).toFixed(2).replace(/\.00$/, "");
}

function pctToString(pct: number): string {
  return String(Math.round(pct * 100) / 100);
}

export function initialPrices(
  markups: Markups,
  existing?: { supplierId: string | null; purchase: number; retail: number; wholesale: number; dealer: number; noOffer?: boolean },
  offers: OfferRow[] = [],
): PricesState {
  const availableOffers = offers.filter((offer) => !offer.noOffer);
  const firstOffer = {
    deliveryDays: "",
    quality: "",
    selectedOfferId: (availableOffers.find((o) => o.selected) ?? availableOffers[0])?.id ?? "",
    noOffer: availableOffers.length === 0 ? (existing?.noOffer ?? offers.length > 0) : false,
  };
  if (!existing) {
    const empty = (kind: SaleKind): PriceField => ({ pct: pctToString(markups[MARKUP_KEY[kind]]), rub: "" });
    return {
      supplierId: "",
      purchaseRub: "",
      sale: { retail: empty("retail"), wholesale: empty("wholesale"), dealer: empty("dealer") },
      ...firstOffer,
    };
  }
  const field = (kind: SaleKind, price: number): PriceField => ({
    pct: pctToString(
      existing.purchase > 0 ? markupOf(existing.purchase, price) : markups[MARKUP_KEY[kind]],
    ),
    rub: kopecksToRub(price),
  });
  return {
    supplierId: existing.supplierId ?? "",
    purchaseRub: kopecksToRub(existing.purchase),
    sale: {
      retail: field("retail", existing.retail),
      wholesale: field("wholesale", existing.wholesale),
      dealer: field("dealer", existing.dealer),
    },
    ...firstOffer,
  };
}

const formatPrice = (kopecks: number) =>
  (kopecks / 100).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₽";
const formatDay = (d: Date) => new Date(d).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
const formatDays = (n: number | null) => (n === null ? "—" : `${n} дн.`);

/**
 * Supplier offers of the product, view only. With more than one, the box on
 * the left picks the one whose price the site prices follow. New offers come
 * from «Проценка».
 */
function OffersTable({
  offers,
  selectedId,
  onSelect,
}: {
  offers: OfferRow[];
  selectedId: string;
  onSelect: (offer: OfferRow) => void;
}) {
  const role = useRole();
  const choosable = offers.filter((offer) => !offer.noOffer).length >= 1;
  return (
    <div>
      <p className="text-sm text-foreground/60">Предложения поставщиков</p>
      <FitWidth className="mt-1">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-foreground/10 text-left text-foreground/50">
              {choosable && <th className="w-8 py-2" />}
              <th className="py-2 pr-3 font-normal">Поставщик</th>
              <th className="py-2 pr-3 font-normal">Цена</th>
              <th className="py-2 pr-3 font-normal">Срок поставки</th>
              <th className="py-2 pr-3 font-normal">Качество</th>
              <th className="py-2 font-normal">Актуальность</th>
            </tr>
          </thead>
          <tbody>
            {offers.map((o) => {
              const selected = o.id === selectedId;
              return (
                <tr
                  key={o.id}
                  className={`border-b border-foreground/10 ${selected && choosable ? "bg-green-600/5" : ""}`}
                >
                  {choosable && (
                    <td className="py-2">
                      {!o.noOffer && (
                        <input
                          type="radio"
                          name="selected-offer"
                          value={o.id}
                          checked={selected}
                          onChange={() => onSelect(o)}
                          aria-label={`Цена на сайте от ${o.supplierName ?? "поставщика"}`}
                          title="Эта цена будет указана на сайте"
                        />
                      )}
                    </td>
                  )}
                  <td className="py-2 pr-3">{supplierDisplayName({ name: o.supplierName, city: o.supplierCity, country: o.supplierCountry }, role)}</td>
                  <td className="whitespace-nowrap py-2 pr-3 font-medium">{o.noOffer ? "Нет предложения" : formatPrice(o.price)}</td>
                  <td className="whitespace-nowrap py-2 pr-3">{formatDays(o.deliveryDays)}</td>
                  <td className="py-2 pr-3">{o.quality ?? "—"}</td>
                  <td className="whitespace-nowrap py-2 text-foreground/60">{formatDay(o.updatedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </FitWidth>
      <p className="mt-1 text-xs text-foreground/50">
        {choosable
          ? "Отмеченная цена закупки — основа цен на сайте. Изменение применится после «Сохранить»."
          : "Новые предложения добавляются через «Проценку»."}
      </p>
    </div>
  );
}

const inputClassName =
  "w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50";

export function ProductPricesPanel({
  value,
  onChange,
  suppliers,
  offers = [],
}: {
  value: PricesState;
  onChange: (next: PricesState) => void;
  suppliers: { id: string; name: string; city: string | null; country: string | null; inn: string | null }[];
  /** Supplier offers of an existing card; empty for a new product. */
  offers?: OfferRow[];
}) {
  const role = useRole();
  const purchase = toKopecks(value.purchaseRub);
  const hasAvailableOffers = offers.some((offer) => !offer.noOffer);

  function setPurchase(purchaseRub: string) {
    onChange(setPurchaseState(purchaseRub));
  }

  function selectOffer(offer: OfferRow) {
    onChange({ ...setPurchaseState(kopecksToRub(offer.price)), selectedOfferId: offer.id, noOffer: false });
  }

  function setPurchaseState(purchaseRub: string): PricesState {
    const nextPurchase = toKopecks(purchaseRub);
    const sale = { ...value.sale };
    // Keep each markup % and move the price with the purchase price.
    for (const { kind } of SALE_KINDS) {
      const pct = parseFloat(sale[kind].pct.replace(",", "."));
      sale[kind] = {
        pct: sale[kind].pct,
        rub: nextPurchase !== null && Number.isFinite(pct) ? kopecksToRub(applyMarkup(nextPurchase, pct)) : "",
      };
    }
    return { ...value, purchaseRub, sale };
  }

  function setPct(kind: SaleKind, pctText: string) {
    const pct = parseFloat(pctText.replace(",", "."));
    const rub =
      purchase !== null && Number.isFinite(pct) ? kopecksToRub(applyMarkup(purchase, pct)) : value.sale[kind].rub;
    onChange({ ...value, sale: { ...value.sale, [kind]: { pct: pctText, rub } } });
  }

  function setRub(kind: SaleKind, rubText: string) {
    const price = toKopecks(rubText);
    const pct =
      purchase !== null && purchase > 0 && price !== null
        ? pctToString(markupOf(purchase, price))
        : value.sale[kind].pct;
    onChange({ ...value, sale: { ...value.sale, [kind]: { pct, rub: rubText } } });
  }

  return (
    <div className="space-y-4">
      {hasAvailableOffers ? (
        <OffersTable offers={offers} selectedId={value.selectedOfferId} onSelect={selectOffer} />
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm text-foreground/70">
            <input
              type="checkbox"
              checked={value.noOffer}
              onChange={(event) => {
                const noOffer = event.target.checked;
                onChange({
                  ...value,
                  noOffer,
                  ...(noOffer
                    ? {
                        purchaseRub: "",
                        sale: Object.fromEntries(SALE_KINDS.map(({ kind }) => [kind, { ...value.sale[kind], rub: "" }])) as PricesState["sale"],
                      }
                    : {}),
                });
              }}
            />
            Нет предложения
          </label>
          {value.noOffer && (
            <p className="text-sm text-foreground/50">
              Товар будет отображаться на сайте как «По запросу», пока поставщик не сообщит цену.
            </p>
          )}
          <div>
            <label htmlFor="supplierId" className="text-sm text-foreground/60">
              Поставщик
            </label>
            <SearchSelect
              id="supplierId"
              value={value.supplierId}
              onChange={(supplierId) => onChange({ ...value, supplierId })}
              options={suppliers.map((s) => ({
                value: s.id,
                label: supplierDisplayName({ name: s.name, city: s.city, country: s.country }, role),
                hint: s.inn ? `ИНН ${s.inn}` : undefined,
              }))}
              emptyLabel="— не выбран —"
              placeholder="Название или ИНН поставщика"
              className="mt-1"
            />
            {suppliers.length === 0 && (
              <p className="mt-1 text-xs text-foreground/50">
                Поставщиков пока нет — добавьте компанию с ролью «Поставщик» в CRM → Компании.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="purchaseRub" className="text-sm text-foreground/60">
              Закупочная цена, ₽
            </label>
            <input
              id="purchaseRub"
              inputMode="decimal"
              value={value.purchaseRub}
              disabled={value.noOffer}
              onChange={(e) => setPurchase(e.target.value)}
              className={`mt-1 ${inputClassName}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="deliveryDays" className="text-sm text-foreground/60">
                Срок поставки, дн.
              </label>
              <input
                id="deliveryDays"
                inputMode="numeric"
                value={value.deliveryDays}
                onChange={(e) => onChange({ ...value, deliveryDays: e.target.value.replace(/\D/g, "").slice(0, 3) })}
                className={`mt-1 ${inputClassName}`}
              />
            </div>
            <div>
              <label htmlFor="quality" className="text-sm text-foreground/60">
                Качество
              </label>
              <input
                id="quality"
                list="quality-suggestions"
                value={value.quality}
                onChange={(e) => onChange({ ...value, quality: e.target.value })}
                className={`mt-1 ${inputClassName}`}
              />
              <datalist id="quality-suggestions">
                {QUALITY_SUGGESTIONS.map((q) => (
                  <option key={q} value={q} />
                ))}
              </datalist>
            </div>
          </div>
          {offers.length > 0 && (
            <OffersTable offers={offers} selectedId={value.selectedOfferId} onSelect={selectOffer} />
          )}
        </>
      )}

      <FitWidth>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-foreground/50">
              <th className="pb-1 pr-3 font-normal">Цена</th>
              <th className="pb-1 pr-3 font-normal">Наценка, %</th>
              <th className="pb-1 font-normal">Цена, ₽</th>
            </tr>
          </thead>
          <tbody>
            {SALE_KINDS.map(({ kind, label, hint }) => (
              <tr key={kind}>
                <td className="py-1 pr-3">
                  {label}
                  {hint && <div className="text-xs text-foreground/40">{hint}</div>}
                </td>
                <td className="py-1 pr-3">
                  <input
                    aria-label={`${label}: наценка, %`}
                    inputMode="decimal"
                    value={value.sale[kind].pct}
                    disabled={value.noOffer}
                    onChange={(e) => setPct(kind, e.target.value)}
                    className={inputClassName}
                  />
                </td>
                <td className="py-1">
                  <input
                    aria-label={`${label}: цена, ₽`}
                    inputMode="decimal"
                    value={value.sale[kind].rub}
                    disabled={value.noOffer}
                    onChange={(e) => setRub(kind, e.target.value)}
                    className={inputClassName}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </FitWidth>
    </div>
  );
}
