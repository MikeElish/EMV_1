import "server-only";
import { prisma } from "@/lib/prisma";
import { DELIVERY_SERVICE_ID } from "@/lib/order-status";
import { refreshOrder } from "@/lib/order-status";
import type { Db } from "@/lib/order-status";

/** Delivery fee in kopecks for shop-paid ADDRESS and TERMINAL methods. */
export function deliveryFeeForMethod(method: "ADDRESS" | "TERMINAL"): number {
  return method === "TERMINAL" ? 2500_00 : 5000_00;
}

type DistributableItem = {
  id: string;
  quantity: number;
  priceSnapshot: number;
  status: string;
};

/**
 * Splits a delivery fee evenly across active order lines, per unit.
 * Returns the new unit priceSnapshot for each affected line. The total
 * added amount equals the fee exactly (remainder is spread one kopeck at
 * a time over the first lines).
 */
export function distributeDeliveryFee(
  items: DistributableItem[],
  fee: number
): { itemId: string; priceSnapshot: number }[] {
  const active = items.filter((i) => i.status !== "CANCELLED" && i.quantity > 0);
  const totalQuantity = active.reduce((sum, i) => sum + i.quantity, 0);
  if (totalQuantity === 0 || fee <= 0) return [];

  const perUnit = Math.floor(fee / totalQuantity);
  let remainder = fee - perUnit * totalQuantity;
  return active.map((item, idx) => ({
    itemId: item.id,
    priceSnapshot: item.priceSnapshot + perUnit + (idx < remainder ? 1 : 0),
  }));
}

/**
 * Creates the planned logistics extra-cost document for an order.
 */
export async function createDeliveryExtraCost(
  db: Db,
  orderId: string,
  fee: number,
  employeeId: string | null,
  date?: Date | null
) {
  if (fee <= 0) return;
  const orderDate =
    date ??
    (await db.orderItem.findFirst({
      where: { orderId, deliveryDate: { not: null } },
      orderBy: { deliveryDate: "asc" },
      select: { deliveryDate: true },
    }))?.deliveryDate ??
    new Date();

  await db.extraCost.create({
    data: {
      orderId,
      serviceId: DELIVERY_SERVICE_ID,
      amount: fee,
      kind: "Логистика",
      status: "Запланировано",
      employeeId,
      date: orderDate,
      lines: {
        create: {
          kind: "SERVICE",
          serviceId: DELIVERY_SERVICE_ID,
          name: "Услуга по организации доставки (экспедированию) малогабаритного груза",
          quantity: 1,
          price: fee,
          sum: fee,
        },
      },
    },
  });
}

/**
 * Removes the separate delivery fee from an order and spreads it across
 * the active order lines. Creates the matching logistics extra-cost.
 * The order's deliveryFee field is zeroed because the fee is now inside
 * each line's priceSnapshot.
 */
export async function absorbDeliveryFee(
  db: typeof prisma,
  orderId: string,
  method: "ADDRESS" | "TERMINAL",
  employeeId: string | null
) {
  const existing = await db.extraCost.findFirst({
    where: { orderId, serviceId: DELIVERY_SERVICE_ID },
  });
  if (existing) return; // already absorbed

  const fee = deliveryFeeForMethod(method);
  const items = await db.orderItem.findMany({
    where: { orderId },
    select: { id: true, quantity: true, priceSnapshot: true, status: true },
  });
  const updates = distributeDeliveryFee(items, fee);

  await db.$transaction(async (tx) => {
    for (const { itemId, priceSnapshot } of updates) {
      await tx.orderItem.update({ where: { id: itemId }, data: { priceSnapshot } });
    }
    await tx.order.update({
      where: { id: orderId },
      data: { deliveryFee: 0, deliveryPaidByRecipient: false },
    });
    await createDeliveryExtraCost(tx, orderId, fee, employeeId);
  });

  await refreshOrder(db, orderId);
}

/**
 * Backfill: clears the separate deliveryFee from existing orders and drops
 * the matching extra-cost document. Used when the new logistics model is
 * introduced.
 */
export async function clearLegacyDeliveryFee(db: typeof prisma, orderId: string) {
  await db.$transaction([
    db.order.update({ where: { id: orderId }, data: { deliveryFee: 0 } }),
    db.extraCost.deleteMany({ where: { orderId, serviceId: DELIVERY_SERVICE_ID } }),
  ]);
  await refreshOrder(db, orderId);
}
