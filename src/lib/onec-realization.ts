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

type OneCGtdRef = { Description?: string; Код?: string };
type OneCCountryRef = { Code?: string; Description?: string };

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
    НомерГТД?: OneCGtdRef | string;
    СтранаПроисхождения?: OneCCountryRef | string;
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

function refValue(v: unknown): string | undefined {
  if (typeof v === "string") return v || undefined;
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return String(obj.Description ?? obj.Код ?? obj.Code ?? "").trim() || undefined;
  }
  return undefined;
}

function countryCode(v: unknown): string | undefined {
  if (typeof v === "string") return v || undefined;
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return String(obj.Code ?? obj.Код ?? "").trim() || undefined;
  }
  return undefined;
}

/** Full realization with its lines. */
export async function getOneCRealization(ref: string): Promise<OneCRealization> {
  const r = await oneCGet<OneCSaleDetail>(
    `/${q(SALE)}(guid'${ref}')?$select=Ref_Key,Number,Date,СуммаДокумента,Товары`
  );
  return {
    ref: r.Ref_Key,
    number: r.Number,
    date: new Date(`${r.Date}+03:00`),
    amount: Math.round((r.СуммаДокумента ?? 0) * 100),
    lines: (r.Товары ?? []).map((l) => ({
      itemRef: l.Номенклатура_Key,
      quantity: l.Количество,
      price: l.Цена,
      sum: l.Сумма,
      vatRate: l.СтавкаНДС,
      vatSum: l.СуммаНДС,
      countryCode: countryCode(l.СтранаПроисхождения),
      countryName: refValue(l.СтранаПроисхождения),
      gtdNumber: refValue(l.НомерГТД),
    })),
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
