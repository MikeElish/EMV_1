import "server-only";
import { prisma } from "@/lib/prisma";
import { freeStock, setLineStatuses, type LineStatusChange } from "@/lib/order-status";
import type { OrderStatus } from "@prisma/client";

// Centralized stock reservation rebalance: when stock goes down (shipment,
// 1С sync, etc.), READY_TO_SHIP lines that no longer fit must move to
// AWAITING_SUPPLY. Oldest orders keep the reservation first.

async function createSupplierLineForItem(item: {
  id: string;
  orderId: string;
  productId: string;
  offerId: string | null;
  quantity: number;
}) {
  if (!item.offerId) return;
  const offer = await prisma.supplierOffer.findUnique({
    where: { id: item.offerId },
    select: { supplierId: true, price: true, quotedPrice: true, currency: true, exchangeRate: true },
  });
  if (!offer?.supplierId) return;

  const purchase = await prisma.supplierPurchase.create({
    data: { supplierId: offer.supplierId, orderId: item.orderId },
  });
  await prisma.supplierOrderLine.create({
    data: {
      productId: item.productId,
      supplierId: offer.supplierId,
      offerId: item.offerId,
      price: offer.price,
      quotedPrice: offer.quotedPrice ?? offer.price,
      currency: offer.currency ?? "RUB",
      exchangeRate: offer.exchangeRate ?? 1,
      quantity: item.quantity,
      orderItemId: item.id,
      purchaseId: purchase.id,
    },
  });
}

/** Move READY_TO_SHIP lines to AWAITING_SUPPLY when stock no longer covers them. */
export async function rebalanceReadyToShip(productIds: string[]) {
  if (!productIds.length) return;

  const lines = await prisma.orderItem.findMany({
    where: { productId: { in: productIds }, status: "READY_TO_SHIP" },
    orderBy: { order: { createdAt: "asc" } },
    include: { order: { select: { createdAt: true } } },
  });
  if (!lines.length) return;

  const left = await freeStock(prisma, productIds);
  const downgrade: Map<string, LineStatusChange[]> = new Map();

  for (const line of lines) {
    const available = left.get(line.productId) ?? 0;
    if (available >= line.quantity) {
      left.set(line.productId, available - line.quantity);
      continue;
    }
    const list = downgrade.get(line.orderId) ?? [];
    list.push({ itemId: line.id, status: "AWAITING_SUPPLY" as OrderStatus });
    downgrade.set(line.orderId, list);
  }

  for (const [orderId, changes] of downgrade) {
    await setLineStatuses(orderId, changes, { notify: true });
  }

  // Lines that just lost their reservation and have no supplier order line
  // need a new order to the supplier.
  for (const line of lines) {
    if (!downgrade.has(line.orderId)) continue;
    const changed = downgrade.get(line.orderId)!;
    if (!changed.some((c) => c.itemId === line.id)) continue;
    const existing = await prisma.supplierOrderLine.findFirst({
      where: { orderItemId: line.id, status: { not: "DELIVERED" } },
      select: { id: true },
    });
    if (!existing) {
      await createSupplierLineForItem(line);
    }
  }
}
