import { z } from "zod";

// Column order is positional (left to right), not matched by header text —
// the header row is just human-readable labels for the admin filling the
// sheet, so the exact wording in row 1 doesn't matter for parsing.
export const IMPORT_COLUMN_ORDER = [
  "brand",
  "name",
  "sku",
  "stock",
  "purchasePrice",
  "retailPrice",
  "wholesalePrice",
  "dealerPrice",
  "supplier",
  "categorySlug",
  "machineType",
  "compatibleWith",
  "description",
  "images",
] as const;

export const IMPORT_COLUMN_LABELS: Record<
  (typeof IMPORT_COLUMN_ORDER)[number],
  string
> = {
  brand: "Бренд",
  name: "Наименование товара",
  sku: "Артикул товара",
  stock: "Количество в наличии",
  purchasePrice: "Цена закупки",
  retailPrice: "Цена розничная",
  wholesalePrice: "Цена оптовая",
  dealerPrice: "Цена дилерская",
  supplier: "Поставщик (ИНН или название)",
  categorySlug: "Категория товара",
  machineType: "Тип машины",
  compatibleWith: "Модель машины",
  description: "Описание",
  images: "Картинка",
};

const optionalPrice = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce.number().min(0, "Цена должна быть числом ≥ 0").optional()
);

const optionalText = z.preprocess(
  (v) => (typeof v === "string" && !v.trim() ? undefined : v),
  z.string().trim().optional()
);

export const csvRowSchema = z.object({
  brand: z.string().trim().min(1, "Бренд обязателен"),
  name: z.string().trim().min(1, "Наименование товара обязательно"),
  sku: z.string().trim().min(1, "Артикул товара обязателен"),
  // Empty or "0" means the product has no stock on hand -- it stays
  // importable and is simply shown storefront-side as "Под заказ".
  stock: z.coerce.number().int().min(0, "Количество должно быть целым числом ≥ 0"),
  purchasePrice: optionalPrice,
  // Empty means "calculate from the base markup in Настройки → Цены".
  retailPrice: optionalPrice,
  wholesalePrice: optionalPrice,
  dealerPrice: optionalPrice,
  // Matched against a company with the role "Поставщик" by INN or by name.
  supplier: optionalText,
  // Matched against either the category's name or its slug (see
  // resolveImportCategory in actions/admin/import.ts) -- so Cyrillic names
  // like "Гидравлика" work here, not just the Latin slug.
  categorySlug: z.string().trim().min(1, "Категория товара обязательна"),
  machineType: z.string().trim().optional(),
  compatibleWith: z.string().trim().optional(),
  description: z.string().trim().optional(),
  images: z.string().trim().optional(),
});

export type CsvRow = z.infer<typeof csvRowSchema>;

// A row that passed csvRowSchema validation and had its category resolved
// to an existing Category, plus enough bookkeeping (row number, current DB
// stock if the SKU already exists) to drive the duplicate-SKU and
// stock-decrease review steps client-side before anything is written.
export type AnalyzedRow = Omit<CsvRow, "purchasePrice"> & {
  purchasePrice: number;
  rowNumber: number;
  categoryId: string;
  supplierId: string;
  /** Stock already in the system for this SKU, or null if it's a new product. */
  currentStock: number | null;
};

export type DuplicateGroup = {
  sku: string;
  rows: AnalyzedRow[];
};

export type ImportAnalysis = {
  errors: { row: number; message: string }[];
  duplicateGroups: DuplicateGroup[];
  singleRows: AnalyzedRow[];
};

export const CSV_TEMPLATE_HEADER = IMPORT_COLUMN_ORDER.map(
  (key) => IMPORT_COLUMN_LABELS[key]
).join(",");

export const CSV_TEMPLATE_EXAMPLE = [
  "CAT",
  "Гидроцилиндр стрелы",
  "EMV-1001",
  "3",
  "37500",
  "",
  "",
  "",
  "7700000000",
  "Гидравлика",
  "Экскаватор",
  "CAT 320|CAT 325",
  "Оригинальная запчасть",
  "",
].join(",");
