"use server";

import ExcelJS from "exceljs";
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { accessDenied } from "@/lib/access-server";
import { prisma } from "@/lib/prisma";
import { parseSupplierCurrency, type SupplierCurrency } from "@/lib/supplier-currency";
import { upsertSupplierOffer, syncSelectedOffer, markSupplierOfferNoOffer } from "@/lib/supplier-offers";

export type ActionResult = { ok: true } | { ok: false; error: string };

export type PartnerStockView = {
  id: string;
  supplierId: string;
  supplierName: string;
  productId: string | null;
  offerId: string | null;
  brand: string | null;
  name: string | null;
  sku: string | null;
  quantity: number | null;
  price: number | null;
  total: number | null;
  source: string;
  updatedAt: Date;
};

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const kopecks = (rub: number) => Math.round(rub * 100);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

async function syncPartnerStockOffer(
  db: Prisma.TransactionClient,
  productId: string | null | undefined,
  supplierId: string,
  price: number | null | undefined,
  quantity: number | null | undefined
) {
  if (!productId || !price || price <= 0) return null;

  const existing = await db.supplierOffer.findFirst({
    where: { productId, supplierId },
    orderBy: { priceUpdatedAt: "desc" },
    select: { quality: true },
  });

  const saved = await upsertSupplierOffer(
    db,
    productId,
    {
      supplierId,
      price,
      deliveryDays: null,
      quality: existing?.quality ?? "Партнёрская сеть",
      currency: "RUB",
      quotedPrice: price,
      exchangeRate: 1,
      logisticsMarkupPercent: 0,
      inStock: true,
      stockQuantity: quantity,
    },
    { selectIfNone: true }
  );

  await syncSelectedOffer(db, productId);
  return saved;
}

export async function listPartnerStocks(supplierId?: string | null): Promise<PartnerStockView[]> {
  await accessDenied("warehouse.partner-network", "view");
  const stocks = await prisma.partnerStock.findMany({
    where: supplierId ? { supplierId } : undefined,
    include: { supplier: { select: { name: true } }, product: { select: { brand: true, name: true, sku: true } } },
    orderBy: [{ supplier: { name: "asc" } }, { updatedAt: "desc" }],
  });
  return stocks.map((s) => ({
    id: s.id,
    supplierId: s.supplierId,
    supplierName: s.supplier.name,
    productId: s.productId,
    offerId: s.offerId,
    brand: s.brand ?? s.product?.brand ?? null,
    name: s.name ?? s.product?.name ?? null,
    sku: s.sku ?? s.product?.sku ?? null,
    quantity: s.quantity,
    price: s.price,
    total: s.total,
    source: s.source,
    updatedAt: s.updatedAt,
  }));
}

export async function getSuppliers() {
  return prisma.company.findMany({
    where: { type: { equals: "Поставщик", mode: "insensitive" } },
    select: { id: true, name: true, inn: true },
    orderBy: { name: "asc" },
  });
}

function normalizeSku(sku: string) {
  return sku.toUpperCase().replace(/[\s\-_.\/\\]/g, "");
}

function findProductBySkuBrand(
  sku: string,
  brand: string,
  products: { id: string; sku: string; brand: string | null }[]
) {
  const key = normalizeSku(sku);
  const candidates = products.filter((p) => normalizeSku(p.sku) === key);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return candidates.find((p) => (p.brand ?? "").toUpperCase() === brand.toUpperCase()) ?? candidates[0];
}

export async function savePartnerStock(
  id: string | null,
  data: {
    supplierId: string;
    productId?: string | null;
    brand?: string | null;
    name?: string | null;
    sku?: string | null;
    quantity?: number | null;
    price?: number | null;
    total?: number | null;
  }
): Promise<ActionResult> {
  const denied = await accessDenied("warehouse.partner-network");
  if (denied) return denied;
  if (!data.supplierId) return { ok: false, error: "Выберите поставщика" };
  const supplier = await prisma.company.findUnique({ where: { id: data.supplierId }, select: { id: true } });
  if (!supplier) return { ok: false, error: "Поставщик не найден" };

  const quantity = data.quantity ?? null;
  const price = data.price ?? null;
  const total = data.total ?? (quantity !== null && price !== null ? quantity * price : null);
  const sku = data.sku?.trim() || null;
  const brand = data.brand?.trim() || null;

  let productId = data.productId ?? null;
  if (!productId && sku) {
    const products = await prisma.product.findMany({ select: { id: true, sku: true, brand: true } });
    const matched = findProductBySkuBrand(sku, brand ?? "", products);
    productId = matched?.id ?? null;
  }

  let partnerStockId = id;
  if (id) {
    await prisma.partnerStock.update({
      where: { id },
      data: {
        supplierId: data.supplierId,
        productId,
        brand,
        name: data.name?.trim() || null,
        sku,
        quantity,
        price,
        total,
        source: "MANUAL",
      },
    });
  } else {
    const created = await prisma.partnerStock.create({
      data: {
        supplierId: data.supplierId,
        productId,
        brand,
        name: data.name?.trim() || null,
        sku,
        quantity,
        price,
        total,
        source: "MANUAL",
      },
    });
    partnerStockId = created.id;
  }

  if (partnerStockId && productId && price && price > 0) {
    const offer = await syncPartnerStockOffer(prisma, productId, data.supplierId, price, quantity);
    if (offer) {
      await prisma.partnerStock.update({ where: { id: partnerStockId }, data: { offerId: offer.id } });
    }
  }

  revalidatePath("/admin/warehouse/partner-network");
  return { ok: true };
}

export async function deletePartnerStock(id: string): Promise<ActionResult> {
  const denied = await accessDenied("warehouse.partner-network");
  if (denied) return denied;
  const before = await prisma.partnerStock.findUnique({
    where: { id },
    select: { productId: true, supplierId: true },
  });
  await prisma.partnerStock.delete({ where: { id } });
  if (before?.productId && before.supplierId) {
    await markSupplierOfferNoOffer(prisma, before.productId, before.supplierId);
  }
  revalidatePath("/admin/warehouse/partner-network");
  return { ok: true };
}

export async function importPartnerStockFile(formData: FormData): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const denied = await accessDenied("warehouse.partner-network");
  if (denied) return { ok: false, error: denied.error };
  const supplierId = String(formData.get("supplierId") ?? "");
  const file = formData.get("file");
  if (!supplierId) return { ok: false, error: "Выберите поставщика" };
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Выберите файл" };
  if (file.size > MAX_FILE_SIZE) return { ok: false, error: "Файл больше 20 МБ" };
  const supplier = await prisma.company.findUnique({ where: { id: supplierId }, select: { id: true } });
  if (!supplier) return { ok: false, error: "Поставщик не найден" };

  let raw: unknown[][];
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    if (file.name.toLowerCase().endsWith(".csv")) {
      raw = bytes.toString("utf8").split("\n").map((line) => line.split(";").map((cell) => cell.trim()));
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      const sheet = workbook.worksheets[0];
      if (!sheet) return { ok: false, error: "В файле нет листа" };
      raw = [];
      sheet.eachRow((row) => raw.push(row.values as unknown[]));
    }
  } catch (e) {
    return { ok: false, error: `Не удалось прочитать файл: ${(e as Error).message}` };
  }

  const header = (raw[0] ?? []).map((v) => String(v ?? "").trim().toLowerCase());
  const brandCol = header.findIndex((h) => /^бренд|^производитель/.test(h));
  const skuCol = header.findIndex((h) => /^артикул/.test(h));
  const qtyCol = header.findIndex((h) => /^кол/.test(h));
  const priceCol = header.findIndex((h) => /^цена/.test(h));
  if (brandCol < 0 || skuCol < 0 || qtyCol < 0 || priceCol < 0) {
    return { ok: false, error: "В файле должны быть столбцы: Бренд, Артикул, Количество, Цена" };
  }

  const products = await prisma.product.findMany({ select: { id: true, sku: true, brand: true } });

  let count = 0;
  await prisma.$transaction(async (tx) => {
    for (let i = 1; i < raw.length; i++) {
      const cells = raw[i];
      if (!cells || cells.every((c) => c === "" || c == null)) continue;
      const brand = String(cells[brandCol] ?? "").trim();
      const sku = String(cells[skuCol] ?? "").trim();
      const qty = num(cells[qtyCol]);
      const priceVal = num(cells[priceCol]);
      if (!sku || !(qty >= 0) || !(priceVal >= 0)) continue;
      const price = kopecks(priceVal);
      const total = Math.round(qty * price);
      const product = findProductBySkuBrand(sku, brand, products);
      const partnerStock = await tx.partnerStock.upsert({
        where: { supplierId_sku: { supplierId, sku } },
        create: {
          supplierId,
          productId: product?.id ?? null,
          brand: brand || null,
          sku,
          quantity: Math.round(qty),
          price,
          total,
          source: "MANUAL",
        },
        update: {
          brand: brand || null,
          sku,
          quantity: Math.round(qty),
          price,
          total,
          source: "MANUAL",
        },
      });
      if (product?.id && price > 0) {
        const offer = await syncPartnerStockOffer(tx, product.id, supplierId, price, Math.round(qty));
        if (offer && offer.id !== partnerStock.offerId) {
          await tx.partnerStock.update({ where: { id: partnerStock.id }, data: { offerId: offer.id } });
        }
      }
      count++;
    }
  });
  revalidatePath("/admin/warehouse/partner-network");
  return { ok: true, count };
}
