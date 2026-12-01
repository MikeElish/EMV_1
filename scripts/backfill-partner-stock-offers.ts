import { prisma } from "@/lib/prisma";
import { upsertSupplierOffer, syncSelectedOffer } from "@/lib/supplier-offers";

async function main() {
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
    console.log(`processed ${processed}/${stocks.length}: product ${stock.productId}, supplier ${stock.supplierId}`);
  }

  console.log(`\nDone: ${processed} offers synced, ${skipped} skipped`);
}

main();
