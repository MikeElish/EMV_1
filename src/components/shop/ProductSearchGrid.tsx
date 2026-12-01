"use client";

import { useMemo, useState } from "react";
import type { Product } from "@prisma/client";
import { ProductGrid } from "./ProductGrid";

export function ProductSearchGrid({
  products,
  placeholder = "Поиск по товарам...",
}: {
  products: Product[];
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return products;
    return products.filter((p) => {
      const name = p.name.toLowerCase();
      const sku = p.sku?.toLowerCase() ?? "";
      const brand = p.brand?.toLowerCase() ?? "";
      return name.includes(trimmed) || sku.includes(trimmed) || brand.includes(trimmed);
    });
  }, [products, query]);

  return (
    <ProductGrid
      products={filtered}
      topLeft={
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="w-full max-w-xs rounded-md border border-foreground/20 bg-background px-3 py-2 text-sm text-foreground placeholder:text-foreground/40 focus:border-green-400 focus:outline-none"
        />
      }
    />
  );
}
