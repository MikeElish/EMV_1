"use client";

import { createContext, useContext, useMemo } from "react";
import { useCustomerEntry } from "@/components/shop/CustomerPrices";
import { formatRub, formatShopPrice, PRICE_ON_REQUEST } from "@/lib/money";
import type { ShopOffer } from "@/lib/shop-offer";
import type { ShopCatalogProduct } from "@/lib/shop-types";
import { RowOrderButton } from "@/components/shop/RowOrderButton";

// Products with several supplier offers (Проценка): the shop shows «от …»
// and lets the customer pick one. Only site prices, quality and delivery
// time reach the browser -- never the supplier or the purchase price.

export type { ShopOffer };

const OffersContext = createContext<Record<string, ShopOffer[]>>({});

export function ShopOffersProvider({
  offers,
  children,
}: {
  offers: Record<string, ShopOffer[]>;
  children: React.ReactNode;
}) {
  return <OffersContext.Provider value={offers}>{children}</OffersContext.Provider>;
}

/** The product's offers when it has at least one, else null. */
export function useProductOffers(productId: string): ShopOffer[] | null {
  const offers = useContext(OffersContext)[productId];
  return offers && offers.length > 0 ? offers : null;
}

/** The offers at the signed-in client's own prices (its company's «Тип цен»), the shop's otherwise. */
export function usePricedOffers(productId: string): ShopOffer[] | null {
  const offers = useProductOffers(productId);
  const entry = useCustomerEntry(productId);
  return useMemo(() => (offers && entry ? offers.map((o) => ({ ...o, price: entry.offers[o.id] ?? o.price })) : offers), [offers, entry]);
}

export const offerDays =(o: ShopOffer) => (o.deliveryDays === null ? "—" : `${o.deliveryDays} дн.`);
export const offerLabel = (o: ShopOffer) => [o.quality, o.deliveryDays !== null ? `${o.deliveryDays} дн.` : null].filter(Boolean).join(", ");

/** «от 1 200 ₽» for a product with several offers, its own price otherwise; «По запросу» without one. */
export function OfferPrice({ product }: { product: ShopCatalogProduct }) {
  const offers = usePricedOffers(product.id);
  const own = useCustomerEntry(product.id)?.price ?? product.price;
  const prices = [own, ...(offers ?? []).map((o) => o.price)].filter((p) => p > 0);
  if (prices.length === 0) return <span className="font-normal text-foreground/70">{PRICE_ON_REQUEST}</span>;
  if (!offers) return <>{formatShopPrice(own)}</>;
  return (
    <>
      <span className="font-normal text-foreground/60">от </span>
      {formatRub(Math.min(...prices))}
    </>
  );
}

/** The list that drops down under a product: Качество, Цена, Срок поставки, Заказать. */
export function OffersDropdown({ product, offers: shopOffers }: { product: ShopCatalogProduct; offers: ShopOffer[] }) {
  const entry = useCustomerEntry(product.id);
  const offers = entry ? shopOffers.map((o) => ({ ...o, price: entry.offers[o.id] ?? o.price })) : shopOffers;
  return (
    <div className="border-b border-foreground/10 bg-foreground/[0.03] py-2" role="region" aria-label="Предложения">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-foreground/50">
            <th className="pb-1 px-3 font-normal">Качество</th>
            <th className="pb-1 px-3 text-right font-normal">Цена</th>
            <th className="pb-1 px-3 font-normal">Срок поставки</th>
            <th className="pb-1 px-3" />
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => {
            const highlight = product.stock <= 0 && product.partnerStock > 0 && offers.length > 1 && o.inStock;
            return (
              <tr
                key={o.id}
                className="border-t border-foreground/10"
                title={highlight ? "В наличии у партнёра" : undefined}
              >
                <td className={`py-1.5 px-3 ${highlight ? "border-y-2 border-l-2 border-green-500 bg-green-500/5" : ""}`}>{o.quality ?? "—"}</td>
                <td className={`whitespace-nowrap py-1.5 px-3 text-right font-medium ${highlight ? "border-y-2 border-green-500 bg-green-500/5" : ""}`}>{formatRub(o.price)}</td>
                <td className={`whitespace-nowrap py-1.5 px-3 ${highlight ? "border-y-2 border-green-500 bg-green-500/5" : ""}`}>{offerDays(o)}</td>
                <td className={`py-1.5 px-3 text-right ${highlight ? "border-y-2 border-r-2 border-green-500 bg-green-500/5" : ""}`}>
                  <div className="flex justify-end">
                    <RowOrderButton product={product} offer={o} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Product card / quick view: all offers under the price, each with «Заказать». */
export function ProductOffersBlock({ product }: { product: ShopCatalogProduct }) {
  const offers = useProductOffers(product.id);
  if (!offers) return null;
  return (
    <div className="mt-5 overflow-hidden rounded-lg border border-foreground/10">
      <p className="px-3 pt-2 text-sm font-medium">Предложения</p>
      <OffersDropdown product={product} offers={offers} />
    </div>
  );
}
