"use server";

import { parse } from "csv-parse/sync";
import { read, utils } from "xlsx";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/access-server";
import { releaseAwaitingSupply } from "@/lib/order-status";
import { recordOffer } from "@/lib/supplier-offers";
import {
  csvRowSchema,
  IMPORT_COLUMN_ORDER,
  type AnalyzedRow,
  type DuplicateGroup,
  type ImportAnalysis,
} from "@/lib/validators/csv";
import { buildProductSlug } from "@/lib/slug";
import { rublesToKopecksRoundedUp } from "@/lib/money";
import { findCanonicalBrand } from "@/lib/normalize-brand";
import { applyWatermark } from "@/lib/watermark";
import { applyMarkup } from "@/lib/pricing";
import { getMarkups, getSuppliers } from "@/lib/price-settings";
import { uploadWatermarkedImage } from "@/lib/image-storage";

export type ImportSummary = {
  ok: boolean;
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
};

function splitList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Fetches each image URL from the import file, applies the same watermark
 * as the admin upload form, and re-hosts it on our own Blob storage -- a
 * broken/unreachable link is skipped rather than failing the whole row.
 */
async function resolveImportImages(urls: string[]): Promise<string[]> {
  const resolved: string[] = [];
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      const watermarked = await applyWatermark(buffer);
      resolved.push(await uploadWatermarkedImage(watermarked, `${crypto.randomUUID()}.jpg`));
    } catch {
      // Skip this image; the product itself is still created/updated.
    }
  }
  return resolved;
}

/**
 * Import sheets are filled in by hand, and admins naturally write the
 * category's human-readable Cyrillic name (e.g. "Гидравлика") rather than
 * its Latin slug ("gidravlika") -- so a row matches a category by either,
 * case- and whitespace-insensitively.
 */
function buildCategoryLookup(categories: { id: string; name: string; slug: string }[]) {
  const byKey = new Map<string, { id: string; name: string; slug: string }>();
  for (const category of categories) {
    byKey.set(category.slug.trim().toLowerCase(), category);
    byKey.set(category.name.trim().toLowerCase(), category);
  }
  return (value: string) => byKey.get(value.trim().toLowerCase());
}

function buildSupplierLookup(suppliers: { id: string; name: string; inn: string | null }[]) {
  const byKey = new Map<string, string>();
  for (const supplier of suppliers) {
    byKey.set(supplier.name.trim().toLowerCase(), supplier.id);
    if (supplier.inn) byKey.set(supplier.inn.trim(), supplier.id);
  }
  return (value: string) => byKey.get(value.trim()) ?? byKey.get(value.trim().toLowerCase());
}

function rowArrayToRecord(row: unknown[]): Record<string, string> {
  const record: Record<string, string> = {};
  IMPORT_COLUMN_ORDER.forEach((key, index) => {
    const value = row[index];
    record[key] = value == null ? "" : String(value).trim();
  });
  return record;
}

function importColumnIndexes(header: unknown[]): number[] {
  const keys = new Map<string, RegExp>([
    ["brand", /^(бренд|производитель)$/],
    ["name", /^наименование/],
    ["sku", /^артикул( товара)?$/],
    ["stock", /^(количество в наличии|количество|остаток)$/],
    ["purchasePrice", /^(цена закупки|закупочная цена)$/],
    ["retailPrice", /^(цена розничная|розничная цена)$/],
    ["wholesalePrice", /^(цена оптовая|оптовая цена)$/],
    ["dealerPrice", /^(цена дилерская|дилерская цена)$/],
    ["supplier", /^поставщик/],
    ["categorySlug", /^категория/],
    ["machineType", /^тип машины/],
    ["compatibleWith", /^модель машины/],
    ["description", /^описание/],
    ["images", /^(картинка|изображение)/],
  ]);
  const indexes = new Map<string, number>();
  header.forEach((value, index) => {
    const label = String(value ?? "").trim().replace(/^\uFEFF/, "").toLowerCase();
    for (const [key, pattern] of keys) {
      if (pattern.test(label)) {
        indexes.set(key, index);
        break;
      }
    }
  });

  const required = ["brand", "name", "sku", "categorySlug"];
  if (!required.every((key) => indexes.has(key))) {
    return IMPORT_COLUMN_ORDER.map((_, index) => index);
  }
  return IMPORT_COLUMN_ORDER.map((key) => indexes.get(key) ?? -1);
}

async function parseFileToRows(file: File): Promise<unknown[][]> {
  const isExcel = /\.xlsx?$/i.test(file.name);
  if (isExcel) {
    const buffer = await file.arrayBuffer();
    const workbook = read(buffer, { type: "buffer" });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    return utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: "" });
  }
  const text = await file.text();
  return parse(text, { columns: false, skip_empty_lines: true, trim: true });
}

/**
 * Parses and validates the uploaded file, but writes nothing to the
 * database. Resolves categories and looks up each SKU's current stock so
 * the client can run the admin through the duplicate-SKU and
 * stock-decrease review steps before anything is committed.
 */
export async function analyzeImportFile(formData: FormData): Promise<ImportAnalysis | { fileError: string }> {
  await requireSection("crm.products", "edit");

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { fileError: "Файл не выбран" };
  }

  let rows: unknown[][];
  try {
    rows = await parseFileToRows(file);
  } catch (e) {
    return { fileError: `Не удалось разобрать файл: ${(e as Error).message}` };
  }

  // First row is always treated as a human-readable label row and skipped —
  // standard headers identify columns; unrecognized/custom headers retain the
  // legacy positional format.
  const dataRows = rows.slice(1);
  const columnIndexes = importColumnIndexes(rows[0] ?? []);

  const [categories, suppliers] = await Promise.all([prisma.category.findMany(), getSuppliers()]);
  const resolveCategory = buildCategoryLookup(categories);
  const resolveSupplier = buildSupplierLookup(suppliers);

  const errors: { row: number; message: string }[] = [];
  const validRows: Omit<AnalyzedRow, "currentStock">[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // +1 for header row, +1 for 1-based
    const row = dataRows[i];
    if (row.every((cell) => cell === "" || cell == null)) continue; // skip blank rows

    const record = rowArrayToRecord(columnIndexes.map((index) => (index < 0 ? "" : row[index])));
    const parsed = csvRowSchema.safeParse(record);
    if (!parsed.success) {
      errors.push({ row: rowNumber, message: parsed.error.issues[0]?.message ?? "Некорректная строка" });
      continue;
    }

    const category = resolveCategory(parsed.data.categorySlug);
    if (!category) {
      errors.push({
        row: rowNumber,
        message: `Категория '${parsed.data.categorySlug}' не найдена (укажите название или slug существующей категории)`,
      });
      continue;
    }

    const brand = findCanonicalBrand(parsed.data.brand);
    if (!brand) {
      errors.push({
        row: rowNumber,
        message: `Бренд '${parsed.data.brand}' не найден в системе (укажите бренд из списка)`,
      });
      continue;
    }

    const supplierId = parsed.data.supplier ? resolveSupplier(parsed.data.supplier) : undefined;
    if (parsed.data.supplier && !supplierId) {
      errors.push({
        row: rowNumber,
        message: `Поставщик '${parsed.data.supplier}' не найден (нужна компания с ролью «Поставщик» — укажите её ИНН или название)`,
      });
      continue;
    }

    validRows.push({
      ...parsed.data,
      purchasePrice: parsed.data.purchasePrice ?? 0,
      brand,
      rowNumber,
      categoryId: category.id,
      supplierId: supplierId ?? "",
    });
  }

  const skus = [...new Set(validRows.map((r) => r.sku))];
  const existingProducts = await prisma.product.findMany({
    where: { sku: { in: skus } },
    select: { sku: true, stock: true },
  });
  const stockBySku = new Map(existingProducts.map((p) => [p.sku, p.stock]));

  const analyzedRows: AnalyzedRow[] = validRows.map((r) => ({
    ...r,
    currentStock: stockBySku.get(r.sku) ?? null,
  }));

  const bySku = new Map<string, AnalyzedRow[]>();
  for (const row of analyzedRows) {
    const group = bySku.get(row.sku);
    if (group) group.push(row);
    else bySku.set(row.sku, [row]);
  }

  const duplicateGroups: DuplicateGroup[] = [];
  const singleRows: AnalyzedRow[] = [];
  for (const [sku, rowsForSku] of bySku) {
    if (rowsForSku.length > 1) duplicateGroups.push({ sku, rows: rowsForSku });
    else singleRows.push(rowsForSku[0]);
  }

  return { errors, duplicateGroups, singleRows };
}

/**
 * Writes the finalized, already-reviewed set of rows to the database.
 * Called after the client has resolved any duplicate-SKU picks and any
 * stock-decrease decisions from analyzeImportFile's result.
 */
export async function commitImportRows(rows: AnalyzedRow[]): Promise<ImportSummary> {
  await requireSection("crm.products", "edit");

  let created = 0;
  let updated = 0;
  const errors: { row: number; message: string }[] = [];

  // Every row touched by this call shares one timestamp, so the whole batch
  // can later be recognized as "the last upload" (e.g. by the homepage's
  // "Новое поступление" rotator) via an exact newArrivalAt match.
  const importedAt = new Date();
  const markups = await getMarkups();
  const restockedIds: string[] = [];

  for (const row of rows) {
    const category = await prisma.category.findUnique({ where: { id: row.categoryId } });
    if (!category) {
      errors.push({ row: row.rowNumber, message: `Категория '${row.categorySlug}' не найдена` });
      continue;
    }

    const compatibleWith = splitList(row.compatibleWith);
    const attributes: Prisma.InputJsonObject = {
      ...(row.machineType ? { machineType: row.machineType } : {}),
      ...(compatibleWith.length > 0 ? { compatibleWith } : {}),
    };

    const purchasePrice = rublesToKopecksRoundedUp(row.purchasePrice);
    const saleOrMarkup = (rub: number | undefined, markup: number) =>
      rub === undefined ? applyMarkup(purchasePrice, markup) : rublesToKopecksRoundedUp(rub);
    const pricing = {
      purchasePrice,
      retailPrice: saleOrMarkup(row.retailPrice, markups.retailMarkup),
      dealerPrice: saleOrMarkup(row.dealerPrice, markups.dealerMarkup),
      tenderPrice: saleOrMarkup(undefined, markups.tenderMarkup),
      supplierId: row.supplierId || null,
    };
    const hasOffer = Boolean(row.supplierId && purchasePrice > 0);

    const data = {
      name: row.name,
      slug: buildProductSlug(row.brand, row.sku),
      description: row.description || null,
      price: saleOrMarkup(row.wholesalePrice, markups.wholesaleMarkup),
      stock: row.stock,
      categoryId: category.id,
      brand: row.brand || null,
      noOffer: !hasOffer,
      images: await resolveImportImages(splitList(row.images)),
      attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
    };

    try {
      const existing = await prisma.product.findUnique({ where: { sku: row.sku } });
      if (existing) {
        const restocked = row.stock > existing.stock;
        await prisma.product.update({
          where: { sku: row.sku },
          data: {
            ...data,
            ...(hasOffer ? {} : { isActive: true }),
            ...(restocked ? { newArrivalAt: importedAt } : {}),
            pricing: { upsert: { create: pricing, update: pricing } },
          },
        });
        if (restocked) restockedIds.push(existing.id);
        if (hasOffer) {
          await recordOffer(prisma, existing.id, { supplierId: row.supplierId, price: purchasePrice });
        } else {
          await prisma.supplierOffer.updateMany({
            where: { productId: existing.id },
            data: { noOffer: true, selected: false },
          });
        }
        updated++;
      } else {
        await prisma.product.create({
          data: {
            sku: row.sku,
            newArrivalAt: importedAt,
            isActive: true,
            ...data,
            pricing: { create: pricing },
            ...(hasOffer
              ? { offers: { create: { supplierId: row.supplierId, price: purchasePrice, selected: true } } }
              : {}),
          },
        });
        created++;
      }
    } catch (e) {
      errors.push({ row: row.rowNumber, message: (e as Error).message });
    }
  }

  await releaseAwaitingSupply(restockedIds);

  revalidatePath("/admin/crm/products");
  revalidatePath("/admin/crm/orders");
  revalidatePath("/shop");
  revalidatePath("/shop/cart");

  return { ok: errors.length === 0, created, updated, errors };
}
