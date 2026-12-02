import { prisma } from "../src/lib/prisma";
import { clearLegacyDeliveryFee } from "../src/lib/delivery-fee";

async function main() {
  const orders = await prisma.order.findMany({
    where: { deliveryPaidByRecipient: false, deliveryFee: { gt: 0 } },
    select: { id: true, orderNumber: true, deliveryFee: true },
  });
  console.log(`Found ${orders.length} orders with legacy delivery fee`);

  for (const o of orders) {
    try {
      await clearLegacyDeliveryFee(prisma, o.id);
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
