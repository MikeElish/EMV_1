import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { upsertSupplierOffer, syncSelectedOffer } from "@/lib/supplier-offers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const host = request.headers.get("host");
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded || (host !== "localhost:3000" && host !== "127.0.0.1:3000")) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const stocks = await prisma.partnerStock.findMany({
    where: { productId: { not: null }, price: { gt: 0 } },
    select: { id: true, productId: true, supplierId: true, price: true, quantity: true, offerId: true },
  });

  let processed = 0;
  let skipped = 0;

  for (const stock of stocks) {
    if (!stock.productId || !stock.price || stock.price <= 0) {
      skipped++;
      continue;
    }

    const existing = await prisma.supplierOffer.findFirst({
      where: { productId: stock.productId, supplierId: stock.supplierId },
      orderBy: { priceUpdatedAt: "desc" },
      select: { quality: true },
    });

    const offer = await upsertSupplierOffer(
      prisma,
      stock.productId,
      {
        supplierId: stock.supplierId,
        price: stock.price,
        deliveryDays: 0,
        quality: existing?.quality ?? "Партнёрская сеть",
        currency: "RUB",
        quotedPrice: stock.price,
        exchangeRate: 1,
        logisticsMarkupPercent: 0,
        inStock: true,
        stockQuantity: stock.quantity,
      },
      { selectIfNone: true }
    );

    await syncSelectedOffer(prisma, stock.productId);

    if (offer && offer.id !== stock.offerId) {
      await prisma.partnerStock.update({ where: { id: stock.id }, data: { offerId: offer.id } });
    }

    processed++;
  }

  return NextResponse.json({ processed, skipped, total: stocks.length });
}
