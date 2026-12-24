"use server";

import { revalidatePath } from "next/cache";
import { Prisma, OrderStatus, SupplierOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessDenied, assignedManagerDenied, getMyAccess, ownerOnly, requireSection } from "@/lib/access-server";
import { freeStock, refreshOrder, setLineStatuses, type Db } from "@/lib/order-status";
import { SHIPPED_STATUSES } from "@/lib/validators/orders";
import { ORDER_STATUS_OF_SUPPLIER } from "@/lib/validators/supplier-orders";
import {
  createSupplierAwaitingPaymentTask,
  createSupplierDeliveredTask,
} from "@/lib/task-automation";
import { orderSheetBase64, orderSheetFileName, type SheetResult } from "@/lib/order-sheet";
import { addPurchaseFile } from "@/lib/supplier-purchases";
import { ownerManualInputEnabled } from "@/lib/manual-input";
import { priceWithSupplierLogistics } from "@/lib/supplier-pricing";
import { parseSupplierCurrency } from "@/lib/supplier-currency";
import { applyOrderSurcharges } from "@/lib/order-surcharge";
import { companyTier } from "@/lib/customer-pricing";
import { applyMarkup, markupOf, tierPrice } from "@/lib/pricing";
import { getMarkups } from "@/lib/price-settings";

export type ActionResult = { ok: true } | { ok: false; error: string };
type PurchaseResult = { ok: true; message: string } | { ok: false; error: string };
type ManualSupplierOrderTarget = {
  id: string;
  orderNumber: string;
  customerName: string;
  quantity: number;
  remainingQuantity: number;
  placeholderLineId: string | null;
};

const MAX_SHEET_ROWS = 20000;

async function supplierLinesAssignmentDenied(ids: string | string[]) {
  const me = await getMyAccess();
  if (!me) return { ok: false as const, error: "Требуется вход" };
  if (me.role === "OWNER") return null;
  const lines = await prisma.supplierOrderLine.findMany({
    where: { id: { in: Array.isArray(ids) ? ids : [ids] } },
    select: {
      buyerOrderNumber: true,
      orderItem: { select: { order: { select: { managerId: true } } } },
    },
  });
  if (!lines.length) return { ok: false as const, error: "Позиция не найдена" };
  const orderNumbers = [...new Set(lines.map((line) => line.buyerOrderNumber).filter((value): value is string => !!value))];
  const orders = orderNumbers.length
    ? await prisma.order.findMany({ where: { orderNumber: { in: orderNumbers } }, select: { orderNumber: true, managerId: true } })
    : [];
  const managerByOrderNumber = new Map(orders.map((order) => [order.orderNumber, order.managerId]));
  const denied = await assignedManagerDenied(
    lines.every((line) => (line.orderItem?.order.managerId ?? managerByOrderNumber.get(line.buyerOrderNumber ?? "") ?? null) === me.userId)
      ? me.userId
      : null
  );
  return denied;
}

export async function getManualSupplierOrderFormData() {
  await requireSection("crm.supplier-orders", "view");
  if (!(await ownerManualInputEnabled())) throw new Error("Ручной ввод выключен в настройках сайта");
  const [products, suppliers] = await Promise.all([
    prisma.product.findMany({
      select: { id: true, sku: true, name: true, brand: true, stock: true, pricing: { select: { purchasePrice: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.company.findMany({
      where: { isOwn: false, OR: [{ type: "Поставщик" }, { supplierOrderLines: { some: {} } }] },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    products: products.map((product) => ({ ...product, purchasePrice: product.pricing?.purchasePrice ?? 0 })),
    suppliers,
  };
}

async function manualSupplierOrderTargets(db: Db, productId: string): Promise<ManualSupplierOrderTarget[]> {
  const items = await db.orderItem.findMany({
    where: {
      productId,
      cancelled: false,
      status: { in: ["CHECKING", "IN_PROGRESS"] },
      product: { pendingRegistration: false },
    },
    select: {
      id: true,
      quantity: true,
      status: true,
      supplierOrderLines: {
        select: {
          id: true,
          quantity: true,
          supplierId: true,
          offerId: true,
          purchaseId: true,
          status: true,
        },
      },
      order: {
        select: {
          orderNumber: true,
          customerName: true,
          buyerCompany: { select: { name: true } },
          createdAt: true,
        },
      },
    },
    orderBy: [{ order: { createdAt: "asc" } }, { id: "asc" }],
  });
  if (!items.length) return [];

  const orderNumbers = [...new Set(items.map((item) => item.order.orderNumber))];
  const legacyLines = await db.supplierOrderLine.findMany({
    where: {
      productId,
      orderItemId: null,
      forStock: false,
      buyerOrderNumber: { in: orderNumbers },
    },
    select: { buyerOrderNumber: true },
  });
  const legacyOrderNumbers = new Set(
    legacyLines.flatMap((line) => (line.buyerOrderNumber ? [line.buyerOrderNumber] : []))
  );

  const free = await freeStock(db, [productId]);
  let available = Math.max(0, free.get(productId) ?? 0);
  for (const item of items) {
    if (item.status === "IN_PROGRESS") available += item.quantity;
  }

  const targets: ManualSupplierOrderTarget[] = [];
  for (const item of items) {
    const stockAvailable = Math.min(available, item.quantity);
    available -= stockAvailable;
    const needed = item.quantity - stockAvailable;
    const placeholderLine = item.supplierOrderLines.find(
      (line) => !line.supplierId && !line.offerId && !line.purchaseId && line.status === "TO_CHECK"
    );
    const alreadyAllocated = item.supplierOrderLines.reduce((sum, line) => {
      const isUnassignedPlaceholder =
        !line.supplierId && !line.offerId && !line.purchaseId && line.status === "TO_CHECK";
      return sum + (isUnassignedPlaceholder ? 0 : line.quantity);
    }, 0);
    const remainingQuantity = Math.max(0, needed - alreadyAllocated);
    if (remainingQuantity <= 0 || legacyOrderNumbers.has(item.order.orderNumber)) continue;
    targets.push({
      id: item.id,
      orderNumber: item.order.orderNumber,
      customerName: item.order.buyerCompany?.name ?? item.order.customerName,
      quantity: item.quantity,
      remainingQuantity,
      placeholderLineId: placeholderLine?.id ?? null,
    });
  }
  return targets;
}

export async function getManualSupplierOrderTargets(productId: string) {
  await requireSection("crm.supplier-orders", "view");
  if (!(await ownerManualInputEnabled())) throw new Error("Ручной ввод выключен в настройках сайта");
  if (typeof productId !== "string" || !productId || productId.length > 200) {
    throw new Error("Некорректный товар");
  }
  const targets = await manualSupplierOrderTargets(prisma, productId);
  return targets.map((target) => ({
    id: target.id,
    orderNumber: target.orderNumber,
    customerName: target.customerName,
    quantity: target.quantity,
    remainingQuantity: target.remainingQuantity,
  }));
}

export async function addManualSupplierOrderLine(
  productId: string,
  supplierId: string,
  quantity: number,
  price: number,
  purchaseTarget: string
): Promise<ActionResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  const ownerDenied = await ownerOnly();
  if (ownerDenied) return ownerDenied;
  if (!(await ownerManualInputEnabled())) return { ok: false, error: "Добавлять позиции может владелец при включённом ручном вводе" };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) return { ok: false, error: "Укажите количество от 1 до 100 000" };
  if (!Number.isInteger(price) || price < 0 || price > 1_000_000_000) return { ok: false, error: "Укажите цену в копейках, не меньше нуля" };
  if (typeof purchaseTarget !== "string" || purchaseTarget.length > 220) {
    return { ok: false, error: "Некорректная привязка закупки" };
  }
  const target = purchaseTarget.trim();
  const forStock = target === "warehouse";
  const orderItemId = target.startsWith("item:") ? target.slice("item:".length).trim() : "";
  if (target && !forStock && !orderItemId) {
    return { ok: false, error: "Выберите позицию заказа покупателя или «На склад»" };
  }
  if (orderItemId.length > 200) return { ok: false, error: "Некорректная позиция заказа покупателя" };

  const result = await prisma.$transaction(async (tx) => {
    const [product, supplier] = await Promise.all([
      tx.product.findUnique({ where: { id: productId }, select: { id: true } }),
      supplierId ? tx.company.findUnique({
        where: { id: supplierId },
        select: { id: true, isOwn: true, supplierProfile: { select: { logisticsMarkupPercent: true } } },
      }) : Promise.resolve(null),
    ]);
    if (!product) return { ok: false as const, error: "Товар не найден" };
    if (supplierId && (!supplier || supplier.isOwn)) return { ok: false as const, error: "Поставщик не найден" };

    const orderTarget = orderItemId
      ? (await manualSupplierOrderTargets(tx, productId)).find((candidate) => candidate.id === orderItemId) ?? null
      : null;
    if (orderItemId && !orderTarget) {
      return { ok: false as const, error: "Потребность в этой позиции уже закрыта или изменилась" };
    }
    if (orderTarget && quantity > orderTarget.remainingQuantity) {
      return {
        ok: false as const,
        error: `Для заказа № ${orderTarget.orderNumber} сейчас требуется не более ${orderTarget.remainingQuantity} шт.`,
      };
    }

    const lineData = {
      productId,
      supplierId: supplier?.id ?? null,
      quantity,
      price: priceWithSupplierLogistics(price, supplier?.supplierProfile?.logisticsMarkupPercent ?? 0),
      quotedPrice: price,
      buyerOrderNumber: orderTarget?.orderNumber ?? null,
      forStock,
      orderItemId: orderTarget?.id ?? null,
      status: "TO_ORDER" as const,
      noOffer: false,
    };
    if (orderTarget?.placeholderLineId) {
      const updated = await tx.supplierOrderLine.updateMany({
        where: {
          id: orderTarget.placeholderLineId,
          productId,
          orderItemId: orderTarget.id,
          supplierId: null,
          offerId: null,
          purchaseId: null,
          status: "TO_CHECK",
        },
        data: lineData,
      });
      if (updated.count !== 1) {
        return { ok: false as const, error: "Строка закупки уже изменена. Обновите страницу и повторите попытку." };
      }
    } else {
      await tx.supplierOrderLine.create({ data: lineData });
    }
    return { ok: true as const };
  });
  if (!result.ok) return result;
  revalidatePath("/admin/crm/supplier-orders");
  revalidatePath("/admin/crm/orders");
  revalidatePath("/admin/warehouse/replenishment");
  return { ok: true };
}

export async function changeSupplierOrderOffer(lineId: string, offerId: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  const assignmentDenied = await supplierLinesAssignmentDenied(lineId);
  if (assignmentDenied) return assignmentDenied;
  if (typeof lineId !== "string" || !lineId || lineId.length > 200 ||
      typeof offerId !== "string" || !offerId || offerId.length > 200) {
    return { ok: false, error: "Выберите предложение поставщика" };
  }
  const line = await prisma.supplierOrderLine.findUnique({ where: { id: lineId }, select: { productId: true, purchaseId: true, orderItemId: true } });
  if (!line) return { ok: false, error: "Позиция не найдена" };
  if (line.purchaseId) return { ok: false, error: "Поставщик уже получил заказ — изменить выбор нельзя" };
  const offer = await prisma.supplierOffer.findFirst({
    where: {
      id: offerId,
      productId: line.productId,
      supplierId: { not: null },
      supplier: { is: { isOwn: false } },
      price: { gt: 0 },
    },
    include: { supplier: { select: { supplierProfile: { select: { logisticsMarkupPercent: true } } } } },
  });
  if (!offer?.supplierId) return { ok: false, error: "Предложение для этой позиции не найдено" };
  const markup = offer.supplier?.supplierProfile?.logisticsMarkupPercent ?? 0;
  const currency = parseSupplierCurrency(offer.currency) ?? "RUB";
  await prisma.supplierOrderLine.update({
    where: { id: lineId },
    data: {
      supplierId: offer.supplierId,
      offerId: offer.id,
      quotedPrice: offer.quotedPrice ?? offer.price,
      currency,
      exchangeRate: offer.exchangeRate,
      logisticsMarkupPercent: offer.logisticsMarkupPercent,
      price: currency === "RUB" ? priceWithSupplierLogistics(offer.price, markup) : offer.price,
      deliveryDays: offer.deliveryDays,
      quality: offer.quality,
      warehouse: offer.warehouse,
      noOffer: false,
    },
  });

  // If this supplier line covers a customer order line that is still being
  // priced, update the customer price to match the newly chosen offer.
  if (line.orderItemId) {
    const orderItem = await prisma.orderItem.findUnique({
      where: { id: line.orderItemId },
      include: {
        order: {
          select: {
            buyerCompanyId: true,
            user: { select: { company: { select: { priceType: true, individualMarkup: true } } } },
          },
        },
      },
    });
    if (
      orderItem &&
      !orderItem.paid &&
      !orderItem.saleRef &&
      (orderItem.status === "CHECKING" || orderItem.status === "IN_PROGRESS")
    ) {
      const company = orderItem.order.buyerCompanyId
        ? await prisma.company.findUnique({
            where: { id: orderItem.order.buyerCompanyId },
            select: { priceType: true, individualMarkup: true },
          })
        : orderItem.order.user?.company ?? null;
      const tier = await companyTier(company);
      const product = await prisma.product.findUnique({
        where: { id: line.productId },
        include: { pricing: { select: { purchasePrice: true, retailPrice: true, dealerPrice: true, tenderPrice: true } } },
      });
      if (product) {
        const sitePrice = tierPrice(product, tier);
        const purchase = product.pricing?.purchasePrice ?? 0;
        const defaults = await getMarkups();
        const markup = purchase > 0 && sitePrice > 0 ? markupOf(purchase, sitePrice) : defaults.wholesaleMarkup;
        const clientPrice = offer.selected ? sitePrice : applyMarkup(offer.price, markup);
        await prisma.orderItem.update({
          where: { id: orderItem.id },
          data: { offerId: offer.id, priceSnapshot: clientPrice },
        });
        await refreshOrder(prisma, orderItem.orderId);
        await applyOrderSurcharges(orderItem.orderId);
        revalidatePath("/admin/crm/orders");
      }
    }
  }

  revalidatePath("/admin/crm/supplier-orders");
  return { ok: true };
}

/**
 * Status of a supplier order line; the customer order line it covers moves to
 * the matching status in CRM → Заказы (unless cancelled or already shipped).
 */
export async function updateSupplierOrderStatus(
  id: string,
  status: SupplierOrderStatus,
  scope: "item" | "order" = "item"
): Promise<ActionResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  if (!Object.values(SupplierOrderStatus).includes(status)) return { ok: false, error: "Некорректный статус" };

  const line = await prisma.supplierOrderLine.findUnique({
    where: { id },
    select: {
      purchaseId: true,
      supplierId: true,
      orderItemId: true,
      buyerOrderNumber: true,
      forStock: true,
    },
  });
  if (!line) return { ok: false, error: "Позиция не найдена" };

  let ids: string[] = [id];
  if (scope === "order") {
    if (line.purchaseId) {
      const related = await prisma.supplierOrderLine.findMany({
        where: { purchaseId: line.purchaseId },
        select: { id: true },
      });
      ids = related.map((r) => r.id);
    } else if (line.supplierId) {
      let orderId: string | undefined;
      if (line.orderItemId) {
        const item = await prisma.orderItem.findUnique({
          where: { id: line.orderItemId },
          select: { orderId: true },
        });
        orderId = item?.orderId;
      }
      const where: Prisma.SupplierOrderLineWhereInput = {
        supplierId: line.supplierId,
        purchaseId: null,
      };
      if (orderId) {
        where.orderItem = { orderId };
      } else if (line.buyerOrderNumber) {
        where.buyerOrderNumber = line.buyerOrderNumber;
      } else if (line.forStock) {
        where.forStock = true;
        where.orderItem = null;
        where.buyerOrderNumber = null;
      }
      const related = await prisma.supplierOrderLine.findMany({ where, select: { id: true } });
      ids = related.map((r) => r.id);
    }
  }

  const assignmentDenied = await supplierLinesAssignmentDenied(ids);
  if (assignmentDenied) return assignmentDenied;

  await prisma.supplierOrderLine.updateMany({ where: { id: { in: ids } }, data: { status } });

  // Sync the linked customer-order lines.
  const items = await prisma.supplierOrderLine.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      orderItemId: true,
      orderItem: { select: { id: true, orderId: true, status: true } },
    },
  });
  const byOrder = new Map<string, { itemId: string; status: OrderStatus }[]>();
  for (const s of items) {
    if (!s.orderItemId || !s.orderItem) continue;
    const next = ORDER_STATUS_OF_SUPPLIER[status];
    if (!next) continue;
    const item = s.orderItem;
    if (item.status === next || item.status === "CANCELLED" || SHIPPED_STATUSES.includes(item.status)) continue;
    const list = byOrder.get(item.orderId) ?? [];
    list.push({ itemId: item.id, status: next });
    byOrder.set(item.orderId, list);
  }
  for (const [orderId, changes] of byOrder) {
    await setLineStatuses(orderId, changes, { notify: true });
  }

  // Tasks for supplier-order status moves done manually.
  for (const s of items) {
    if (s.status === "AWAITING_PAYMENT") {
      createSupplierAwaitingPaymentTask(s.id).catch((e) => console.error("[supplier-payment-task]", e));
    }
    if (s.status === "DELIVERED") {
      createSupplierDeliveredTask(s.id).catch((e) => console.error("[supplier-delivered-task]", e));
    }
  }

  revalidatePath("/admin/crm/supplier-orders");
  revalidatePath("/admin/crm/price-check");
  revalidatePath("/admin/crm/orders");
  revalidatePath("/admin/crm/products");
  revalidatePath("/shop/orders");
  revalidatePath("/admin/warehouse/replenishment");
  return { ok: true };
}

/** «Выгрузка» in Заказ поставщику: the listed lines as an Excel request. */
export async function exportSupplierOrders(ids: string[]): Promise<SheetResult> {
  const denied = await accessDenied("crm.supplier-orders", "view");
  if (denied) return denied;
  if (!ids.length) return { ok: false, error: "Нет позиций для выгрузки" };
  if (ids.length > MAX_SHEET_ROWS) return { ok: false, error: "Слишком много позиций" };
  const lines = await prisma.supplierOrderLine.findMany({
    where: { id: { in: ids } },
    include: { product: { select: { brand: true, name: true, sku: true } } },
  });
  const byId = new Map(lines.map((l) => [l.id, l]));
  const rows = ids.flatMap((id) => {
    const l = byId.get(id);
    return l ? [{
      ...l.product,
      quantity: l.quantity,
      deliveryDays: l.deliveryDays,
      quotedPrice: l.quotedPrice ?? l.price,
      currency: l.currency,
    }] : [];
  });
  return { ok: true, base64: orderSheetBase64(rows), fileName: orderSheetFileName("Заказ поставщику") };
}

/**
 * «Выгрузка» in Проценка: the listed nomenclature as an Excel request.
 * Количество -- what customer lines in «Проверка заказа» need; Срок поставки
 * -- of the selected offer.
 */
export async function exportPriceCheck(productIds: string[]): Promise<SheetResult> {
  const denied = await accessDenied("crm.price-check", "view");
  if (denied) return denied;
  if (!productIds.length) return { ok: false, error: "Нет позиций для выгрузки" };
  if (productIds.length > MAX_SHEET_ROWS) return { ok: false, error: "Слишком много позиций" };
  const [products, checking, offers] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, brand: true, name: true, sku: true } }),
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: { productId: { in: productIds }, status: "CHECKING" },
      _sum: { quantity: true },
    }),
    prisma.supplierOffer.findMany({
      where: { productId: { in: productIds }, selected: true, noOffer: false },
      select: { productId: true, deliveryDays: true, quotedPrice: true, price: true, currency: true },
    }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const quantityOf = new Map(checking.map((c) => [c.productId, c._sum.quantity]));
  const daysOf = new Map(offers.map((o) => [o.productId, o.deliveryDays]));
  const offerOf = new Map(offers.map((o) => [o.productId, o]));
  const rows = productIds.flatMap((id) => {
    const p = byId.get(id);
    const offer = offerOf.get(id);
    return p ? [{
      ...p,
      quantity: quantityOf.get(id) ?? null,
      deliveryDays: daysOf.get(id) ?? null,
      quotedPrice: offer ? offer.quotedPrice ?? offer.price : null,
      currency: offer?.currency ?? "RUB",
    }] : [];
  });
  return { ok: true, base64: orderSheetBase64(rows), fileName: orderSheetFileName("Проценка") };
}

/** Срок поставки of a supplier order line, days (empty -- not known). */
export async function updateSupplierOrderDays(id: string, days: number | null): Promise<ActionResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  const assignmentDenied = await supplierLinesAssignmentDenied(id);
  if (assignmentDenied) return assignmentDenied;
  if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) {
    return { ok: false, error: "Срок поставки — целое число дней от 0 до 365" };
  }
  const updated = await prisma.supplierOrderLine.updateMany({ where: { id }, data: { deliveryDays: days } });
  if (!updated.count) return { ok: false, error: "Позиция не найдена" };
  revalidatePath("/admin/crm/supplier-orders");
  return { ok: true };
}

/**
 * Mark a supplier order line as «Нет предложения» — the supplier confirmed
 * they cannot supply this item (no offer / out of stock).
 */
export async function toggleNoOffer(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  const assignmentDenied = await supplierLinesAssignmentDenied(id);
  if (assignmentDenied) return assignmentDenied;
  const line = await prisma.supplierOrderLine.findUnique({ where: { id }, select: { id: true, noOffer: true } });
  if (!line) return { ok: false, error: "Позиция не найдена" };
  const current = line.noOffer;
  await prisma.supplierOrderLine.update({ where: { id }, data: { noOffer: !current } });
  revalidatePath("/admin/crm/supplier-orders");
  revalidatePath("/admin/crm/price-check");
  return { ok: true };
}

/** A supplier's invoice that came another way: into the line's supplier order (made if not sent yet). */
export async function uploadSupplierInvoice(formData: FormData): Promise<PurchaseResult> {
  const denied = await accessDenied("crm.supplier-orders");
  if (denied) return denied;
  const line = await prisma.supplierOrderLine.findUnique({
    where: { id: String(formData.get("lineId") ?? "") },
    include: { orderItem: { select: { orderId: true, order: { select: { managerId: true } } } } },
  });
  const file = formData.get("file");
  if (!line) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await supplierLinesAssignmentDenied(line.id);
  if (assignmentDenied) return assignmentDenied;
  if (!line.supplierId) return { ok: false, error: "Сначала выберите поставщика в Проценке" };
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Выберите файл" };
  if (file.size > 20 * 1024 * 1024) return { ok: false, error: "Файл больше 20 МБ" };
  let purchaseId = line.purchaseId;
  if (!purchaseId) {
    const linkedOrder = line.orderItem?.orderId
      ? null
      : line.buyerOrderNumber
        ? await prisma.order.findUnique({ where: { orderNumber: line.buyerOrderNumber }, select: { id: true } })
        : null;
    if (line.buyerOrderNumber && !line.orderItem?.orderId && !linkedOrder) {
      return { ok: false, error: `Заказ покупателя № ${line.buyerOrderNumber} не найден` };
    }
    const orderId = line.orderItem?.orderId ?? linkedOrder?.id ?? null;
    const purchase = await prisma.supplierPurchase.create({ data: { supplierId: line.supplierId, orderId } });
    purchaseId = purchase.id;
    // Every line of this supplier and order in «Заказать» goes with it.
    await prisma.supplierOrderLine.updateMany({
      where: {
        supplierId: line.supplierId,
        currency: line.currency,
        purchaseId: null,
        status: "TO_ORDER",
        ...(line.orderItem
          ? { orderItem: { orderId: line.orderItem.orderId } }
          : { orderItem: null, buyerOrderNumber: line.buyerOrderNumber, forStock: line.forStock }),
      },
      data: { purchaseId },
    });
    await prisma.supplierOrderLine.update({ where: { id: line.id }, data: { purchaseId } });
  }
  await addPurchaseFile(purchaseId, "INVOICE", file.name, Buffer.from(await file.arrayBuffer()));
  revalidatePath("/admin/crm/supplier-orders");
  revalidatePath("/admin/warehouse/replenishment");
  return { ok: true, message: "Счёт вложен, позиции — «Требуется оплата»" };
}
