import { prisma } from "../src/lib/prisma";

const DELIVERY_SERVICE_ID = "cmutfgqwk00009rs5aoc3g1xz";

async function refreshOrder(orderId: string) {
  const lines = await prisma.orderItem.findMany({ where: { orderId } });
  const totalAmount = lines.reduce(
    (sum, i) => sum + BigInt(i.priceSnapshot) * BigInt(i.quantity),
    BigInt(0)
  );
  const paid = lines.length > 0 && lines.every((i) => i.paid);
  const deferred = lines.length > 0 && !paid && lines.every((i) => i.deferred);
  await prisma.order.update({
    where: { id: orderId },
    data: { totalAmount, paid, deferred },
  });
}

async function main() {
  const orders = await prisma.order.findMany({
    where: { deliveryPaidByRecipient: false, deliveryFee: { gt: 0 } },
    select: { id: true, orderNumber: true, deliveryFee: true },
  });
  console.log(`Found ${orders.length} orders with legacy delivery fee`);

  for (const o of orders) {
    try {
      await prisma.$transaction([
        prisma.order.update({ where: { id: o.id }, data: { deliveryFee: 0 } }),
        prisma.extraCost.deleteMany({ where: { orderId: o.id, serviceId: DELIVERY_SERVICE_ID } }),
      ]);
      await refreshOrder(o.id);
      console.log(`#${o.orderNumber} (${o.deliveryFee} kopecks) cleared`);
    } catch (error) {
      console.error(`Failed to clear #${o.orderNumber}:`, error);
    }
  }
  console.log("Done");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
