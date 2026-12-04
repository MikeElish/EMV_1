import "server-only";
import { OneCError, oneCGet } from "@/lib/onec";
import { prisma } from "@/lib/prisma";

// Fetching existing «Реализация (акт, накладная, УПД)» documents from 1С.
// The site does not create them; the accountant creates the realization in 1С
// and the site pulls it to generate / attach the УПД.

const q = encodeURIComponent;
const SALE = "Document_РеализацияТоваровУслуг";
const TAX_INVOICE = "Document_СчетФактураВыданный";

export type OneCRealizationLine = {
  /** 1С item ref (Catalog_Номенклатура). */
  itemRef: string;
  /** Quantity in 1С. */
  quantity: number;
  /** Price with VAT, in rubles (1С value). */
  price: number;
  /** Sum with VAT, in rubles. */
  sum: number;
  /** VAT rate string, e.g. "НДС22". */
  vatRate: string;
  /** VAT sum in rubles. */
  vatSum: number;
  /** Country of origin: numeric code (OKSM). */
  countryCode?: string;
  /** Country of origin: short name. */
  countryName?: string;
  /** Customs declaration number (ГТД). */
  gtdNumber?: string;
};

export type OneCRealization = {
  ref: string;
  number: string;
  date: Date;
  amount: number;
  lines: OneCRealizationLine[];
};

type OneCSaleRow = {
  Ref_Key: string;
  Number: string;
  Date: string;
  СуммаДокумента: number;
};

type OneCSaleDetail = {
  Ref_Key: string;
  Number: string;
  Date: string;
  СуммаДокумента: number;
  Товары: {
    Номенклатура_Key: string;
    Количество: number;
    Цена: number;
    Сумма: number;
    СтавкаНДС: string;
    СуммаНДС: number;
    НомерГТД_Key?: string;
    СтранаПроисхождения_Key?: string;
  }[];
};

/** Realizations posted in 1С for a counterparty, newest first. */
export async function findOneCRealizations(counterpartyRef: string): Promise<OneCRealization[]> {
  const filter = q(
    `Контрагент_Key eq guid'${counterpartyRef}' and DeletionMark eq false and Posted eq true and ВидОперации eq 'Товары'`
  );
  const r = await oneCGet<{ value: OneCSaleRow[] }>(
    `/${q(SALE)}?$filter=${filter}&$orderby=${q("Date desc")}&$top=50&$select=Ref_Key,Number,Date,СуммаДокумента`
  );
  return r.value.map((row) => ({
    ref: row.Ref_Key,
    number: row.Number,
    date: new Date(`${row.Date}+03:00`),
    amount: Math.round((row.СуммаДокумента ?? 0) * 100),
    lines: [],
  }));
}

async function fetchCountries(keys: string[]): Promise<Map<string, { code: string; name: string }>> {
  const result = new Map<string, { code: string; name: string }>();
  const filtered = keys.filter(Boolean);
  if (!filtered.length) return result;
  const filter = q(filtered.map((k) => `Ref_Key eq guid'${k}'`).join(" or "));
  const r = await oneCGet<{ value: { Ref_Key: string; Code: string; Description: string }[] }>(
    `/${q("Catalog_СтраныМира")}?$filter=${filter}&$select=Ref_Key,Code,Description`
  );
  for (const row of r.value ?? []) {
    result.set(row.Ref_Key, { code: String(row.Code ?? "").trim(), name: String(row.Description ?? "").trim() });
  }
  return result;
}

async function fetchGtds(keys: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const filtered = keys.filter(Boolean);
  if (!filtered.length) return result;
  const filter = q(filtered.map((k) => `Ref_Key eq guid'${k}'`).join(" or "));
  const r = await oneCGet<{ value: { Ref_Key: string; Code: string; РегистрационныйНомер?: string }[] }>(
    `/${q("Catalog_НомераГТД")}?$filter=${filter}&$select=Ref_Key,Code,РегистрационныйНомер`
  );
  for (const row of r.value ?? []) {
    const value = String(row.РегистрационныйНомер ?? row.Code ?? "").trim();
    if (value) result.set(row.Ref_Key, value);
  }
  return result;
}

/** Full realization with its lines. */
export async function getOneCRealization(ref: string): Promise<OneCRealization> {
  const r = await oneCGet<OneCSaleDetail>(
    `/${q(SALE)}(guid'${ref}')?$select=Ref_Key,Number,Date,СуммаДокумента,Товары`
  );
  const rows = r.Товары ?? [];
  const [countries, gtds] = await Promise.all([
    fetchCountries(rows.map((l) => l.СтранаПроисхождения_Key).filter(Boolean) as string[]),
    fetchGtds(rows.map((l) => l.НомерГТД_Key).filter(Boolean) as string[]),
  ]);
  return {
    ref: r.Ref_Key,
    number: r.Number,
    date: new Date(`${r.Date}+03:00`),
    amount: Math.round((r.СуммаДокумента ?? 0) * 100),
    lines: rows.map((l) => {
      const country = l.СтранаПроисхождения_Key ? countries.get(l.СтранаПроисхождения_Key) : undefined;
      const gtd = l.НомерГТД_Key ? gtds.get(l.НомерГТД_Key) : undefined;
      return {
        itemRef: l.Номенклатура_Key,
        quantity: l.Количество,
        price: l.Цена,
        sum: l.Сумма,
        vatRate: l.СтавкаНДС,
        vatSum: l.СуммаНДС,
        countryCode: country?.code,
        countryName: country?.name,
        gtdNumber: gtd,
      };
    }),
  };
}

/** The УПД number is the Счет-фактура's presentation number linked to the realization. */
export async function getOneCRealizationInvoiceNumber(saleRef: string): Promise<string> {
  const r = await oneCGet<{
    value: { Ref_Key: string; ПредставлениеНомера?: string; Number: string }[];
  }>(
    `/${q(TAX_INVOICE)}?$filter=${q(
      `ДокументОснование eq cast(guid'${saleRef}','${q(SALE)}') and DeletionMark eq false`
    )}&$select=Ref_Key,Number,ПредставлениеНомера`
  );
  const first = r.value[0];
  if (!first) throw new OneCError("К реализации не найден счёт-фактура в 1С");
  return first.ПредставлениеНомера || String(Number(first.Number.replace(/\D/g, "")) || first.Number.trim());
}

/** Which realization refs are already linked to order items on the site. */
export async function usedOneCRealizationRefs(): Promise<Set<string>> {
  const rows = await prisma.orderItem.findMany({
    where: { AND: [{ saleRef: { not: null } }, { saleRef: { not: "" } }] },
    select: { saleRef: true },
    distinct: ["saleRef"],
  });
  return new Set(rows.map((r) => r.saleRef!).filter(Boolean));
}
