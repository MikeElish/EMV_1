import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import type { ShopCatalogProduct } from "@/lib/shop-types";

export const runtime = "nodejs";

const CATALOG_SELECT = {
  id: true,
  sku: true,
  name: true,
  slug: true,
  price: true,
  stock: true,
  partnerStock: true,
  brand: true,
  categoryId: true,
  newArrivalAt: true,
} satisfies Record<keyof ShopCatalogProduct, true>;

type SortOption = "default" | "price_asc" | "price_desc" | "name_asc" | "name_desc" | "sku";

const SORT_COMPARATORS: Record<Exclude<SortOption, "default">, (a: ShopCatalogProduct, b: ShopCatalogProduct) => number> = {
  price_asc: (a, b) => a.price - b.price,
  price_desc: (a, b) => b.price - a.price,
  name_asc: (a, b) => a.name.localeCompare(b.name, "ru"),
  name_desc: (a, b) => b.name.localeCompare(a.name, "ru"),
  sku: (a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: "base" }),
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const categoryId = searchParams.get("categoryId")?.trim() || undefined;
  const brand = searchParams.get("brand")?.trim() || undefined;
  const search = searchParams.get("search")?.trim().toLowerCase() || undefined;
  const sort = (searchParams.get("sort") || "default") as SortOption;

  const where: Prisma.ProductWhereInput = { isActive: true, category: { isActive: true } };
  if (categoryId) where.categoryId = categoryId;
  if (brand) where.brand = brand;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { sku: { contains: search, mode: "insensitive" } },
      { brand: { contains: search, mode: "insensitive" } },
    ];
  }

  const products = (await prisma.product.findMany({
    where,
    select: CATALOG_SELECT,
  })) as unknown as ShopCatalogProduct[];

  const sorted = sort === "default" ? products : [...products].sort(SORT_COMPARATORS[sort]);

  // In-stock items lead the list, out-of-order status aside.
  const result = [
    ...sorted.filter((p) => p.stock > 0 || p.partnerStock > 0),
    ...sorted.filter((p) => p.stock <= 0 && p.partnerStock <= 0),
  ];

  return NextResponse.json(result);
}
