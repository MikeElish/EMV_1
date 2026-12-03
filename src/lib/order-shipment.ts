import "server-only";
import type { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { refreshOrder, setLineStatuses } from "@/lib/order-status";
import { rebalanceReadyToShip } from "@/lib/order-stock-reservation";

// Shared order-line shipment logic: splits a line when only part of the
// ordered quantity is shipped, writes the shipped quantity off stock and
// leaves the remainder in the order.

export type ShipmentResult = {
  shippedItemIds: string[];
  remainderItemIds: string[];
};

/**
 * Ships the given quantities of an order's READY_TO_SHIP lines.
 * - If shipQty < line.quantity, the original line is reduced to shipQty and
 *   shipped; a new line is created for the remainder.
 * - If shipQty == line.quantity, the line is shipped as-is.
 * - Lines with shipQty == 0 are skipped.
 */
export async function shipOrderLines(
  orderId: string,
  quantities: Record<string, number>,
  options: { createSupplierLinesForRemainder?: boolean; skipStockFor?: Set<string> } = {}
): Promise<ShipmentResult> {
  const items = await prisma.orderItem.findMany({
    where: { orderId, status: "READY_TO_SHIP" },
    include: {
      product: { select: { stock: true } },
      supplierOrderLines: { select: { id: true } },
      offer: { select: { supplierId: true, price: true, quotedPrice: true, currency: true, exchangeRate: true } },
    },
  });
  if (!items.length) throw new Error("В заказе нет позиций «Готов к отгрузке»");

  const qtyMap = quantities ?? {};
  const toShip: { itemId: string; qty: number }[] = [];
  const toCreate: {
    item: (typeof items)[number];
    remainingQty: number;
    nextStatus: OrderStatus;
  }[] = [];

  for (const item of items) {
    const orderedQty = item.quantity;
    const shipQty = Math.max(0, Math.min(orderedQty, Number(qtyMap[item.id] ?? orderedQty)));
    if (shipQty === 0) continue;
    toShip.push({ itemId: item.id, qty: shipQty });
    if (shipQty < orderedQty) {
      const remainingQty = orderedQty - shipQty;
      const stockAfter = Math.max(0, item.product.stock - shipQty);
      const nextStatus: OrderStatus = stockAfter >= remainingQty ? "READY_TO_SHIP" : "AWAITING_SUPPLY";
      toCreate.push({ item, remainingQty, nextStatus });
    }
  }

  if (!toShip.length) throw new Error("Не выбрано позиций для отгрузки");

  // Reduce the quantities of the lines that will actually ship now.
  await prisma.$transaction(
    toShip.map(({ itemId, qty }) => prisma.orderItem.update({ where: { id: itemId }, data: { quantity: qty } }))
  );

  await setLineStatuses(
    orderId,
    toShip.map(({ itemId }) => {
      const item = items.find((i) => i.id === itemId)!;
      return { itemId, status: (item.paid ? "DONE" : "SHIPPED_AWAITING_PAYMENT") as OrderStatus };
    }),
    { notify: true, skipStockFor: options.skipStockFor }
  );

  const remainderItemIds: string[] = [];
  if (toCreate.length) {
    await prisma.$transaction(async (tx) => {
      for (const { item, remainingQty, nextStatus } of toCreate) {
        const { supplierOrderLines, offer, product: _product, ...base } = item;
        const newItem = await tx.orderItem.create({
          data: {
            orderId: base.orderId,
            productId: base.productId,
            nameSnapshot: base.nameSnapshot,
            priceSnapshot: base.priceSnapshot,
            quantity: remainingQty,
            status: nextStatus,
            paid: base.paid,
            deferred: base.deferred,
            offerId: base.offerId,
            surcharge: base.surcharge,
            bonus: base.bonus,
            deliveryMethod: base.deliveryMethod,
            deliveryDays: base.deliveryDays,
            deliveryDate: base.deliveryDate,
          },
        });
        remainderItemIds.push(newItem.id);

        if (
          options.createSupplierLinesForRemainder &&
          nextStatus === "AWAITING_SUPPLY" &&
          supplierOrderLines.length === 0 &&
          offer?.supplierId &&
          !options.skipStockFor?.has(base.productId)
        ) {
          const purchase = await tx.supplierPurchase.create({
            data: { supplierId: offer.supplierId, orderId: base.orderId },
          });
          await tx.supplierOrderLine.create({
            data: {
              productId: base.productId,
              supplierId: offer.supplierId,
              offerId: base.offerId,
              price: offer.price,
              quotedPrice: offer.quotedPrice ?? offer.price,
              currency: offer.currency ?? "RUB",
              exchangeRate: offer.exchangeRate ?? 1,
              quantity: remainingQty,
              orderItemId: newItem.id,
              purchaseId: purchase.id,
            },
          });
        }
      }
    });
  }

  await refreshOrder(prisma, orderId);

  // For site-managed stock the write-off happened above; make sure other
  // orders don't keep a READY_TO_SHIP reservation they can no longer fulfil.
  const siteManagedIds = toShip
    .filter(({ itemId }) => !options.skipStockFor?.has(items.find((i) => i.id === itemId)!.productId))
    .map(({ itemId }) => items.find((i) => i.id === itemId)!.productId);
  if (siteManagedIds.length) {
    await rebalanceReadyToShip([...new Set(siteManagedIds)]).catch((e) => console.error("[shipOrderLines] rebalance failed", e));
  }

  return { shippedItemIds: toShip.map((s) => s.itemId), remainderItemIds };
}
