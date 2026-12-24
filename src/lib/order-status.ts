import type { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ORDER_STATUS_PROGRESS,
  SHIPPED_STATUSES,
  STOCK_HOLDING_STATUSES,
} from "@/lib/validators/orders";
import { noticeLineStatusChanges } from "@/lib/order-notifications";
import { supplierStatusFor } from "@/lib/validators/supplier-orders";
import {
  createPaymentTask,
  createReadyToShipTask,
  createShippedAwaitingPaymentTask,
} from "@/lib/task-automation";
import { priceWithSupplierLogistics } from "@/lib/supplier-pricing";
import { parseSupplierCurrency } from "@/lib/supplier-currency";

// Order lines carry their own status; the order's status is derived from
// them. Every status change goes through setLineStatuses so stock, totals,
// the shipping date and the customer's letters stay consistent.

export type Db = Prisma.TransactionClient | typeof prisma;

/** The lines' common status, or the least advanced one while they differ. */
export function aggregateOrderStatus(statuses: OrderStatus[]): OrderStatus {
  const active = statuses.filter((s) => s !== "CANCELLED");
  if (!active.length) return "CANCELLED";
  return active.reduce((min, s) =>
    ORDER_STATUS_PROGRESS.indexOf(s) < ORDER_STATUS_PROGRESS.indexOf(min) ? s : min
  );
}

/** On the shelf minus what in-stock reserved lines already hold, per product. */
export async function freeStock(db: Db, productIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(productIds)];
  const [products, held] = await Promise.all([
    db.product.findMany({ where: { id: { in: ids } }, select: { id: true, stock: true } }),
    db.orderItem.groupBy({
      by: ["productId"],
      where: { productId: { in: ids }, status: { in: STOCK_HOLDING_STATUSES }, stockWrittenOff: false },
      _sum: { quantity: true },
    }),
  ]);
  const heldBy = new Map(held.map((h) => [h.productId, h._sum.quantity ?? 0]));
  return new Map(products.map((p) => [p.id, p.stock - (heldBy.get(p.id) ?? 0)]));
}

/**
 * Statuses for the lines of a new order: not enough free stock -> В работе;
 * in stock -> Готов к отгрузке when paid or on deferral, else Требуется оплата.
 */
export async function initialLineStatuses(
  lines: { productId: string; quantity: number }[],
  canShip: boolean
): Promise<OrderStatus[]> {
  const left = await freeStock(prisma, lines.map((l) => l.productId));
  return lines.map((line) => {
    const free = left.get(line.productId) ?? 0;
    if (free < line.quantity) {
      const available = Math.max(0, free);
      left.set(line.productId, available - Math.min(available, line.quantity));
      return "IN_PROGRESS";
    }
    if (!canShip) return "AWAITING_PAYMENT";
    left.set(line.productId, free - line.quantity);
    return "READY_TO_SHIP";
  });
}

type SummaryLine = {
  status: OrderStatus;
  priceSnapshot: number;
  quantity: number;
  bonus: number;
  paid: boolean;
  deferred: boolean;
  deliveryDate: Date | null;
};

/**
 * The order-level fields derived from its lines: status, total, paid (every
 * active line paid), deferred (every unpaid active line on deferral) and the
 * delivery date (the latest one planned).
 */
function orderSummary(lines: SummaryLine[], deliveryFee: number = 0) {
  const active = lines.filter((l) => l.status !== "CANCELLED");
  const unpaid = active.filter((l) => !l.paid);
  const dates = active.map((l) => l.deliveryDate?.getTime()).filter((t): t is number => t !== undefined);
  return {
    status: aggregateOrderStatus(lines.map((l) => l.status)),
    totalAmount: active.reduce(
      (sum, l) => sum + BigInt(l.priceSnapshot) * BigInt(l.quantity) + BigInt(l.bonus),
      BigInt(0)
    ) + BigInt(deliveryFee),
    paid: active.length > 0 && unpaid.length === 0,
    deferred: unpaid.length > 0 && unpaid.every((l) => l.deferred),
    deliveryDate: dates.length ? new Date(Math.max(...dates)) : null,
  };
}

const DELIVERY_SERVICE_PRODUCT_SKU = "SERVICE-DELIVERY-SMALL";
export const DELIVERY_SERVICE_ID = "cmutfgqwk00009rs5aoc3g1xz";

async function ensureDeliveryExtraCost(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      paid: true,
      deliveryPaidByRecipient: true,
      deliveryFee: true,
      managerId: true,
    },
  });
  if (!order?.paid || order.deliveryPaidByRecipient !== false || order.deliveryFee <= 0) return;

  const existing = await prisma.extraCost.findFirst({
    where: { orderId, serviceId: DELIVERY_SERVICE_ID },
  });
  if (existing) return;

  const nearestDate = await prisma.orderItem.findFirst({
    where: { orderId, deliveryDate: { not: null } },
    orderBy: { deliveryDate: "asc" },
    select: { deliveryDate: true },
  });

  await prisma.extraCost.create({
    data: {
      orderId,
      serviceId: DELIVERY_SERVICE_ID,
      amount: order.deliveryFee,
      kind: "Логистика",
      status: "Запланировано",
      employeeId: order.managerId,
      date: nearestDate?.deliveryDate ?? new Date(),
      lines: {
        create: {
          kind: "SERVICE",
          serviceId: DELIVERY_SERVICE_ID,
          name: "Услуга по организации доставки (экспедированию) малогабаритного груза",
          quantity: 1,
          price: order.deliveryFee,
          sum: order.deliveryFee,
        },
      },
    },
  });
}

/** Recomputes the order-level fields after lines changed outside setLineStatuses. */
export async function refreshOrder(db: Db, orderId: string) {
  const before = await db.order.findUnique({
    where: { id: orderId },
    select: { paid: true, deliveryFee: true },
  });
  const lines = await db.orderItem.findMany({ where: { orderId } });
  await db.order.update({
    where: { id: orderId },
    data: orderSummary(lines, before?.deliveryFee ?? 0),
  });
  const after = await db.order.findUnique({ where: { id: orderId }, select: { paid: true, totalAmount: true } });
  if (!before?.paid && after?.paid) {
    await ensureDeliveryExtraCost(orderId).catch((e) => console.error("[delivery-extra-cost]", e));
    await createPaymentTask(orderId, after.totalAmount).catch((e) => console.error("[payment-task]", e));
  }
}

/**
 * The lines this change applies to: just the one, or (scope "order") it and
 * every other line of its order that isn't cancelled.
 */
export async function targetLines(itemId: string, scope: "item" | "order") {
  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: { orderId: true, order: { select: { items: { select: { id: true, status: true } } } } },
  });
  if (!item) return null;
  const ids =
    scope === "order"
      ? item.order.items.filter((i) => i.id === itemId || i.status !== "CANCELLED").map((i) => i.id)
      : [itemId];
  return { orderId: item.orderId, ids };
}

/**
 * Lines of a new order that aren't in stock («Проверка заказа») go to CRM →
 * Заказ поставщику: the missing quantity, from the offer the customer picked
 * (or the product's selected one).
 */
export async function orderMissingFromSuppliers(orderId: string, productIds?: string[]) {
  const lines = await prisma.orderItem.findMany({
    where: {
      orderId,
      status: { in: ["CHECKING", "IN_PROGRESS"] },
      product: { pendingRegistration: false },
      ...(productIds ? { productId: { in: productIds } } : {}),
    },
    select: { id: true, productId: true, quantity: true, offerId: true, status: true },
  });
  if (!lines.length) return;
  const left = await freeStock(prisma, lines.map((l) => l.productId));
  const existingSupplierLines = await prisma.supplierOrderLine.findMany({
    where: { orderItemId: { in: lines.map((line) => line.id) }, status: { not: "DELIVERED" } },
    select: { orderItemId: true },
  });
  const existingItemIds = new Set(
    existingSupplierLines.flatMap((line) => (line.orderItemId ? [line.orderItemId] : []))
  );
  for (const line of lines) {
    if (line.status === "IN_PROGRESS") {
      left.set(line.productId, (left.get(line.productId) ?? 0) + line.quantity);
    }
  }
  for (const line of lines) {
    const free = Math.max(0, left.get(line.productId) ?? 0);
    const missing = line.quantity - Math.min(free, line.quantity);
    left.set(line.productId, free - (line.quantity - missing));
    if (missing <= 0 || existingItemIds.has(line.id)) continue;
    const supplier = { supplier: { select: { supplierProfile: { select: { logisticsMarkupPercent: true } } } } };
    const directOffer = line.offerId
      ? await prisma.supplierOffer.findFirst({
          where: { id: line.offerId, productId: line.productId, noOffer: false, price: { gt: 0 } },
          include: supplier,
        })
      : null;
    const offer =
      directOffer ??
      (await prisma.supplierOffer.findFirst({
        where: { productId: line.productId, noOffer: false, price: { gt: 0 } },
        orderBy: [{ selected: "desc" }, { priceUpdatedAt: "desc" }],
        include: supplier,
      }));
    const quotedPrice = offer?.quotedPrice ?? offer?.price ?? 0;
    const currency = parseSupplierCurrency(offer?.currency) ?? "RUB";
    const logisticsMarkup = offer?.supplier?.supplierProfile?.logisticsMarkupPercent ?? 0;
    await prisma.supplierOrderLine.create({
      data: {
        productId: line.productId,
        supplierId: offer?.supplierId ?? null,
        offerId: offer?.id ?? null,
        price: currency === "RUB" ? priceWithSupplierLogistics(offer?.price ?? 0, logisticsMarkup) : offer?.price ?? 0,
        quotedPrice,
        currency,
        exchangeRate: offer?.exchangeRate ?? 1,
        logisticsMarkupPercent: offer?.logisticsMarkupPercent ?? 0,
        quantity: missing,
        deliveryDays: offer?.deliveryDays ?? null,
        quality: offer?.quality ?? null,
        warehouse: offer?.warehouse ?? null,
        orderItemId: line.id,
      },
    });
  }
}

export type LineStatusChange = { itemId: string; status: OrderStatus };

/**
 * Applies new statuses to lines of one order: syncs `cancelled`, takes
 * shipped lines off stock (and puts them back if a shipment is undone),
 * recomputes the total and the order status, stamps the shipping date, and
 * -- with `notify` -- writes to the customer.
 */
export async function setLineStatuses(
  orderId: string,
  changes: LineStatusChange[],
  { notify, skipStockFor }: { notify: boolean; skipStockFor?: Set<string> }
): Promise<{ changed: string[] } | null> {
  const wanted = new Map(changes.map((c) => [c.itemId, c.status]));

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        items: true,
        deliveryFee: true,
        shippedAt: true,
        user: { select: { company: { select: { paymentType: true, paymentDeferralDays: true } } } },
      },
    });
    if (!order) return null;

    const changed: string[] = [];
    let shippedNow = false;
    const lines = order.items.map((item) => ({ ...item, status: wanted.get(item.id) ?? item.status }));

    for (const item of order.items) {
      const next = wanted.get(item.id);
      if (!next || next === item.status) continue;
      changed.push(item.id);

      let stockWrittenOff = item.stockWrittenOff;
      const isShipped = SHIPPED_STATUSES.includes(next);
      if (isShipped !== stockWrittenOff && !skipStockFor?.has(item.productId)) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: isShipped ? { decrement: item.quantity } : { increment: item.quantity } },
        });
        stockWrittenOff = isShipped;
      }
      if (next === "SHIPPED_AWAITING_PAYMENT") shippedNow = true;

      await tx.orderItem.update({
        where: { id: item.id },
        data: { status: next, cancelled: next === "CANCELLED", stockWrittenOff },
      });
    }
    if (!changed.length) return { changed };

    const data: Prisma.OrderUpdateInput = orderSummary(lines, order.deliveryFee ?? 0);
    // Stamped only the first time something ships -- a later re-entry (after
    // a correction) doesn't push the date forward.
    if (shippedNow && !order.shippedAt) {
      const shippedAt = new Date();
      data.shippedAt = shippedAt;
      const company = order.user?.company;
      if (company?.paymentType === "DEFERRED" && company.paymentDeferralDays) {
        const planned = new Date(shippedAt);
        planned.setDate(planned.getDate() + company.paymentDeferralDays);
        data.plannedPaymentDate = planned;
      }
    }
    await tx.order.update({ where: { id: orderId }, data });

    // CRM → Заказ поставщику follows its customer lines.
    const supplierLines = await tx.supplierOrderLine.findMany({
      where: { orderItemId: { in: changed } },
      select: { id: true, status: true, orderItemId: true },
    });
    for (const s of supplierLines) {
      const next = supplierStatusFor(wanted.get(s.orderItemId!)!, s.status);
      if (next) await tx.supplierOrderLine.update({ where: { id: s.id }, data: { status: next } });
    }
    return { changed };
  });

  if (result?.changed.length && notify) {
    await noticeLineStatusChanges(orderId, result.changed);
  }

  // Spawn tasks for meaningful manual status moves.
  if (result?.changed.length) {
    const readyToShip = result.changed.some((id) => wanted.get(id) === "READY_TO_SHIP");
    const shippedAwaitingPayment = result.changed.some((id) => wanted.get(id) === "SHIPPED_AWAITING_PAYMENT");
    if (readyToShip) createReadyToShipTask(orderId).catch((e) => console.error("[ready-to-ship-task]", e));
    if (shippedAwaitingPayment) createShippedAwaitingPaymentTask(orderId).catch((e) => console.error("[shipped-awaiting-payment-task]", e));
  }

  return result;
}

/**
 * Payment terms of order lines changed (paid / deferral). Lines that may now
 * ship and were waiting for payment move on to Готов к отгрузке (in stock) or
 * Ожидание поставки; lines that no longer may ship go back from those two to
 * Требуется оплата.
 */
export async function applyPaymentTerms(orderId: string) {
  const items = await prisma.orderItem.findMany({ where: { orderId }, orderBy: { id: "asc" } });
  const changes: LineStatusChange[] = [];
  const waiting = items.filter((i) => (i.paid || i.deferred) && i.status === "AWAITING_PAYMENT");
  const left = await freeStock(prisma, waiting.map((i) => i.productId));
  for (const item of waiting) {
    const free = left.get(item.productId) ?? 0;
    if (free >= item.quantity) {
      left.set(item.productId, free - item.quantity);
      changes.push({ itemId: item.id, status: "READY_TO_SHIP" });
    } else {
      changes.push({ itemId: item.id, status: "AWAITING_SUPPLY" });
    }
  }
  for (const item of items) {
    if (!item.paid && !item.deferred && (item.status === "READY_TO_SHIP" || item.status === "AWAITING_SUPPLY")) {
      changes.push({ itemId: item.id, status: "AWAITING_PAYMENT" });
    }
  }
  if (changes.length) await setLineStatuses(orderId, changes, { notify: true });
}

/**
 * Stock of these products went up: lines waiting for supply get the goods,
 * oldest orders first, while free stock lasts.
 */
export async function releaseAwaitingSupply(productIds: string[]) {
  if (!productIds.length) return;
  const waiting = await prisma.orderItem.findMany({
    where: { productId: { in: productIds }, status: "AWAITING_SUPPLY" },
    select: { id: true, orderId: true, productId: true, quantity: true },
    orderBy: { order: { createdAt: "asc" } },
  });
  if (!waiting.length) return;

  const left = await freeStock(prisma, waiting.map((w) => w.productId));
  const byOrder = new Map<string, LineStatusChange[]>();
  for (const line of waiting) {
    const free = left.get(line.productId) ?? 0;
    if (free < line.quantity) continue;
    left.set(line.productId, free - line.quantity);
    const list = byOrder.get(line.orderId) ?? [];
    list.push({ itemId: line.id, status: "READY_TO_SHIP" });
    byOrder.set(line.orderId, list);
  }
  for (const [orderId, changes] of byOrder) {
    await setLineStatuses(orderId, changes, { notify: true });
  }
}
