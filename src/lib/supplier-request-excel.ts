import "server-only";
import { utils, write } from "xlsx";

export type SupplierRequestExcelLine = {
  brand?: string | null;
  name: string;
  sku: string;
  quantity: number;
};

/**
 * Builds a request Excel sheet for a supplier: article, name, quantity are
 * filled in; price / total / delivery / quality are left blank for the
 * supplier to fill.
 */
export function buildSupplierRequestExcel(lines: SupplierRequestExcelLine[]): Buffer {
  const headers = ["Бренд", "Наименование", "Артикул", "Количество", "Цена", "Итого", "Срок поставки", "Качество"];
  const rows = lines.map((line) => [
    line.brand ?? "",
    line.name,
    line.sku,
    line.quantity,
    "",
    "",
    "",
    "",
  ]);
  const worksheet = utils.aoa_to_sheet([headers, ...rows]);
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, worksheet, "Запрос");
  return write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function isForeignSupplier(country: string | null | undefined): boolean {
  return !!country && country !== "Россия";
}
