import { prisma } from "@/lib/prisma";

async function main() {
  const order = await prisma.order.findFirst({
    where: { orderNumber: "251126/1" },
    include: {
      items: {
        include: {
          product: { select: { id: true, sku: true, name: true, stock: true } },
          offer: { select: { supplierId: true, price: true, quotedPrice: true } },
        },
      },
      user: { select: { company: true } },
      buyerCompany: true,
    },
  });
  if (!order) {
    console.log("Order not found");
    return;
  }

  console.log("Order:", {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    totalAmount: order.totalAmount,
    buyerCompany: order.buyerCompany?.name ?? order.user?.company?.name,
  });

  console.log("\nItems:");
  for (const item of order.items) {
    console.log({
      id: item.id,
      status: item.status,
      name: item.nameSnapshot,
      sku: item.product?.sku,
      quantity: item.quantity,
      priceSnapshot: item.priceSnapshot,
      lineTotal: item.priceSnapshot * item.quantity,
      offerPrice: item.offer?.price,
      saleRef: item.saleRef,
      stockWrittenOff: item.stockWrittenOff,
      cancelled: item.cancelled,
      bonus: item.bonus,
      surcharge: item.surcharge,
    });
  }

  const readyTotal = order.items
    .filter((i) => i.status === "READY_TO_SHIP" && !i.cancelled)
    .reduce((s, i) => s + BigInt(i.priceSnapshot) * BigInt(i.quantity), BigInt(0));
  console.log("\nREADY_TO_SHIP total (kopecks):", readyTotal.toString());
  console.log("READY_TO_SHIP total (rubles):", (Number(readyTotal) / 100).toLocaleString("ru-RU"));

  const activeTotal = order.items
    .filter((i) => !i.cancelled && i.status !== "DONE" && i.status !== "CANCELLED")
    .reduce((s, i) => s + BigInt(i.priceSnapshot) * BigInt(i.quantity) + BigInt(i.bonus ?? 0) + BigInt(i.surcharge ?? 0), BigInt(0));
  console.log("Active items total (kopecks):", activeTotal.toString());
  console.log("Active items total (rubles):", (Number(activeTotal) / 100).toLocaleString("ru-RU"));

  const allTotal = order.items
    .reduce((s, i) => s + BigInt(i.priceSnapshot) * BigInt(i.quantity) + BigInt(i.bonus ?? 0) + BigInt(i.surcharge ?? 0), BigInt(0));
  console.log("All items total incl cancelled (kopecks):", allTotal.toString());
  console.log("All items total incl cancelled (rubles):", (Number(allTotal) / 100).toLocaleString("ru-RU"));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
