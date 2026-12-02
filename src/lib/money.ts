const formatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

const preciseFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const adminFormatter = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function toNumber(minorUnits: number | bigint): number {
  return typeof minorUnits === "bigint" ? Number(minorUnits) : minorUnits;
}

/** price/stock amounts are stored in kopecks (minor units) to avoid float rounding errors */
export function formatRub(minorUnits: number | bigint): string {
  return formatter.format(toNumber(minorUnits) / 100);
}

/** Admin UI price formatter: always shows exactly 2 decimal places. */
export function formatAdminPrice(minorUnits: number | bigint): string {
  return adminFormatter.format(toNumber(minorUnits) / 100);
}

/** A product with no price yet (0) is sold «по запросу»: the manager names the price. */
export const PRICE_ON_REQUEST = "По запросу";

/** Shop prices: «По запросу» instead of 0 ₽. */
export function formatShopPrice(minorUnits: number | bigint): string {
  return minorUnits > 0 ? formatRub(minorUnits) : PRICE_ON_REQUEST;
}

/** Same as formatRub, but always shows exactly 2 decimal places (e.g. for VAT breakdowns). */
export function formatRubPrecise(minorUnits: number | bigint): string {
  return preciseFormatter.format(toNumber(minorUnits) / 100);
}

/**
 * Converts a ruble amount (as typed by an admin, or read from an import
 * sheet) to kopecks, always rounding up rather than to the nearest kopeck.
 * The tiny epsilon subtraction guards against float multiplication
 * artifacts (e.g. 1.1 * 100 === 110.00000000000001), which would otherwise
 * round up an extra kopeck for perfectly round prices.
 */
export function rublesToKopecksRoundedUp(rubles: number): number {
  return Math.ceil(rubles * 100 - 1e-9);
}
