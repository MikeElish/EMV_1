"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { accessDenied, assignedOrderDenied, ownerOnly, requireSection } from "@/lib/access-server";
import { Prisma, OrderStatus, OrderDocumentCategory, DeliveryMethod, CompanyPriceType } from "@prisma/client";
import {
  uploadOrderDocumentFile,
  deleteOrderDocumentFile,
} from "@/lib/order-document-storage";
import {
  applyPaymentTerms,
  DELIVERY_SERVICE_ID,
  initialLineStatuses,
  orderMissingFromSuppliers,
  refreshOrder,
  releaseAwaitingSupply,
  setLineStatuses,
  targetLines,
} from "@/lib/order-status";
import { absorbDeliveryFee } from "@/lib/delivery-fee";
import { sendDeliveryChangeLetter } from "@/lib/order-notifications";
import { issueOrderInvoice } from "@/lib/order-invoice";
import { applyOrderSurcharges } from "@/lib/order-surcharge";
import { ownerManualInputEnabled } from "@/lib/manual-input";
import { tierPrice, type PriceTier } from "@/lib/pricing";
import { customerOrderSheetBase64, orderSheetFileName, type SheetResult } from "@/lib/order-sheet";

export type ActionResult = { ok: true } | { ok: false; error: string };

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB

function revalidateOrders() {
  revalidatePath("/admin/crm/orders");
  revalidatePath("/admin/crm/products");
  revalidatePath("/shop/orders");
  revalidatePath("/admin/crm/supplier-orders");
  revalidatePath("/admin/crm/price-check");
}

/** Status of one line, or (scope "order") of every line of its order that isn't cancelled. */
export async function updateOrderItemStatus(
  itemId: string,
  status: OrderStatus,
  scope: "item" | "order" = "item"
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;

  if (!Object.values(OrderStatus).includes(status)) {
    return { ok: false, error: "Некорректный статус" };
  }
  const target = await targetLines(itemId, scope);
  if (!target) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(target.orderId);
  if (assignmentDenied) return assignmentDenied;
  await setLineStatuses(
    target.orderId,
    target.ids.map((id) => ({ itemId: id, status })),
    { notify: true }
  );
  // A cancelled line «Под заказ» changes what the others share.
  if (status === "CANCELLED") await applyOrderSurcharges(target.orderId);
  revalidateOrders();
  return { ok: true };
}

export type PaymentState = "paid" | "unpaid" | "deferred";
export type LineScope = "item" | "order";

/** Оплачено / Не оплачено / Отсрочка of one line, or (scope "order") of every active line. */
export async function updateLinePayment(
  itemId: string,
  state: PaymentState,
  scope: LineScope = "item"
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!["paid", "unpaid", "deferred"].includes(state)) return { ok: false, error: "Некорректный статус оплаты" };
  const target = await targetLines(itemId, scope);
  if (!target) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(target.orderId);
  if (assignmentDenied) return assignmentDenied;

  await prisma.orderItem.updateMany({
    where: { id: { in: target.ids } },
    data: state === "paid" ? { paid: true } : { paid: false, deferred: state === "deferred" },
  });
  await refreshOrder(prisma, target.orderId);
  await applyPaymentTerms(target.orderId);
  revalidateOrders();
  return { ok: true };
}

/**
 * The price of a line ordered «По запросу» (or any line not paid yet): the
 * order total follows. Price in kopecks, without the surcharge of the lines
 * «Под заказ» -- that is counted again on top.
 */
export async function updateLinePrice(itemId: string, price: number): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!Number.isInteger(price) || price <= 0 || price > 1_000_000_000) return { ok: false, error: "Укажите цену больше нуля" };
  const item = await prisma.orderItem.findUnique({ where: { id: itemId }, select: { orderId: true, paid: true, priceSnapshot: true } });
  if (!item) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(item.orderId);
  if (assignmentDenied) return assignmentDenied;
  if (item.priceSnapshot > 0 && !(await ownerManualInputEnabled())) {
    return { ok: false, error: "Ручной ввод выключен в настройках сайта" };
  }
  // The owner corrects any line («Ручное редактирование»); others only unpaid ones.
  if (item.paid && (await ownerOnly())) return { ok: false, error: "Позиция уже оплачена — цену не меняем" };
  await prisma.orderItem.update({ where: { id: itemId }, data: { priceSnapshot: price, surcharge: 0 } });
  await refreshOrder(prisma, item.orderId);
  await applyOrderSurcharges(item.orderId);
  revalidateOrders();
  return { ok: true };
}

/** Remove the «Под заказ» surcharge from one line (manual mode). */
export async function clearLineSurcharge(itemId: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: { orderId: true, cancelled: true, surcharge: true },
  });
  if (!item) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(item.orderId);
  if (assignmentDenied) return assignmentDenied;
  if (item.cancelled) return { ok: false, error: "Надбавку у отменённой позиции не сбросить" };
  if (item.surcharge === 0) return { ok: true };
  await prisma.orderItem.update({ where: { id: itemId }, data: { surcharge: 0 } });
  await refreshOrder(prisma, item.orderId);
  await applyOrderSurcharges(item.orderId);
  revalidateOrders();
  return { ok: true };
}

/** «Ручное редактирование» (owner): change the quantity of one line. */
export async function updateLineQuantity(itemId: string, quantity: number): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!(await ownerManualInputEnabled())) return { ok: false, error: "Ручной ввод выключен в настройках сайта" };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return { ok: false, error: "Укажите количество" };

  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: { orderId: true, productId: true, quantity: true, stockWrittenOff: true, paid: true },
  });
  if (!item) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(item.orderId);
  if (assignmentDenied) return assignmentDenied;
  if (item.paid && (await ownerOnly())) return { ok: false, error: "Позиция уже оплачена — количество не меняем" };

  const delta = quantity - item.quantity;
  await prisma.$transaction(async (tx) => {
    if (item.stockWrittenOff && delta !== 0) {
      await tx.product.update({
        where: { id: item.productId },
        data: delta > 0 ? { stock: { decrement: delta } } : { stock: { increment: -delta } },
      });
    }
    await tx.orderItem.update({ where: { id: itemId }, data: { quantity } });
    const pendingSupplierLines = await tx.supplierOrderLine.findMany({
      where: { orderItemId: itemId, purchaseId: null, receiptId: null },
    });
    for (const sol of pendingSupplierLines) {
      await tx.supplierOrderLine.update({ where: { id: sol.id }, data: { quantity } });
    }
    await refreshOrder(tx, item.orderId);
  });
  await applyOrderSurcharges(item.orderId);
  revalidateOrders();
  return { ok: true };
}

/** «Ручное редактирование» (owner): add an extra product to an existing order. */
export async function addOrderItem(
  orderId: string,
  productId: string,
  quantity: number,
  price: number,
  offerId?: string
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!(await ownerManualInputEnabled())) return { ok: false, error: "Добавлять товар может владелец при включённом ручном вводе" };
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return { ok: false, error: "Укажите количество" };
  if (!Number.isInteger(price) || price <= 0 || price > 1_000_000_000) return { ok: false, error: "Укажите цену" };

  const [order, product, offer] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId }, select: { deferred: true, items: { select: { deliveryMethod: true }, take: 1 } } }),
    prisma.product.findUnique({ where: { id: productId }, select: { name: true } }),
    offerId
      ? prisma.supplierOffer.findFirst({
          where: { id: offerId, productId, noOffer: false, price: { gt: 0 }, supplierId: { not: null } },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);
  if (!order) return { ok: false, error: "Заказ не найден" };
  if (!product) return { ok: false, error: "Товар не найден" };
  if (offerId && !offer) return { ok: false, error: "Выбранное предложение поставщика недоступно" };

  const [status] = await initialLineStatuses([{ productId, quantity }], order.deferred);
  const deliveryMethod = order.items[0]?.deliveryMethod ?? null;

  await prisma.orderItem.create({
    data: {
      orderId,
      productId,
      offerId: offer?.id ?? null,
      nameSnapshot: product.name,
      priceSnapshot: price,
      quantity,
      status,
      deferred: order.deferred,
      deliveryMethod,
    },
  });
  await orderMissingFromSuppliers(orderId, [productId]);
  await refreshOrder(prisma, orderId);
  await applyOrderSurcharges(orderId);
  revalidateOrders();
  return { ok: true };
}

/** Manual bonus for a line. Before an invoice is issued only the owner may
 *  edit it (when manual input is enabled). After the invoice is issued and
 *  before the line is shipped the order manager may also change it. */
export async function updateLineBonus(itemId: string, bonus: number): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!Number.isInteger(bonus) || bonus < 0 || bonus > 1_000_000_000_000) {
    return { ok: false, error: "Укажите бонус в копейках, не меньше нуля" };
  }

  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      orderId: true,
      saleRef: true,
      status: true,
      paid: true,
      priceSnapshot: true,
      quantity: true,
      order: { select: { invoiceRef: true, totalAmount: true } },
    },
  });
  if (!item) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(item.orderId);
  if (assignmentDenied) return assignmentDenied;
  if (item.status === "CANCELLED") return { ok: false, error: "У отменённой позиции нельзя изменить бонус" };
  if (bonus > 0 && item.priceSnapshot <= 0) return { ok: false, error: "Сначала укажите цену позиции" };
  if (item.paid || item.saleRef) {
    return { ok: false, error: "Бонус нельзя изменить после оплаты или оформления УПД" };
  }

  const shipped = (await import("@/lib/validators/orders")).SHIPPED_STATUSES.includes(item.status);
  const invoiceIssued = !!item.order.invoiceRef;
  if (shipped) {
    return { ok: false, error: "Бонус нельзя изменить после отгрузки" };
  }
  if (!invoiceIssued) {
    const ownerDenied = await ownerOnly();
    if (ownerDenied) return ownerDenied;
    if (!(await ownerManualInputEnabled())) return { ok: false, error: "Ручной ввод выключен в настройках сайта" };
  }

  await prisma.orderItem.update({ where: { id: item.id }, data: { bonus } });
  await refreshOrder(prisma, item.orderId);
  revalidateOrders();
  return { ok: true };
}



export async function updateLineDeliveryDate(
  itemId: string,
  deliveryDate: string | null,
  scope: LineScope = "item"
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const target = await targetLines(itemId, scope);
  if (!target) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(target.orderId);
  if (assignmentDenied) return assignmentDenied;
  await prisma.orderItem.updateMany({
    where: { id: { in: target.ids } },
    data: { deliveryDate: deliveryDate ? new Date(deliveryDate) : null },
  });
  await refreshOrder(prisma, target.orderId);
  revalidateOrders();
  return { ok: true };
}

/**
 * Delivery type changed in CRM: the customer has to confirm it (letter +
 * «Требуется подтверждение» in Мои заказы). Setting it back to what the
 * customer had chosen withdraws the request.
 */
export async function updateLineDelivery(
  itemId: string,
  method: DeliveryMethod,
  scope: LineScope = "item",
  days?: number
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  if (!Object.values(DeliveryMethod).includes(method)) return { ok: false, error: "Некорректный тип доставки" };
  const target = await targetLines(itemId, scope);
  if (!target) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(target.orderId);
  if (assignmentDenied) return assignmentDenied;

  const order = await prisma.order.findUnique({
    where: { id: target.orderId },
    select: { deliveryFee: true, deliveryPaidByRecipient: true, managerId: true },
  });

  const lines = await prisma.orderItem.findMany({ where: { id: { in: target.ids } } });
  const asked: string[] = [];
  for (const line of lines) {
    const methodChanged = line.deliveryMethod !== method;
    const daysChanged = days !== undefined && line.deliveryDays !== days;
    if (!methodChanged && !daysChanged) continue;

    // Only the delivery days changed: no customer confirmation needed.
    if (!methodChanged && daysChanged) {
      await prisma.orderItem.update({ where: { id: line.id }, data: { deliveryDays: Math.max(0, days) } });
      continue;
    }

    // What the customer chose stays the reference until they answer.
    const chosen = line.deliveryConfirmPending ? line.deliveryPrevMethod : line.deliveryMethod;
    const back = chosen === method;
    const data: Prisma.OrderItemUpdateInput = {
      deliveryMethod: method,
      deliveryPrevMethod: back ? null : chosen,
      deliveryConfirmPending: !back,
    };
    if (daysChanged) data.deliveryDays = Math.max(0, days);
    await prisma.orderItem.update({ where: { id: line.id }, data });
    if (!back) asked.push(line.id);
  }
  if (asked.length) {
    sendDeliveryChangeLetter(target.orderId, asked).catch((error) =>
      console.error("[orders] delivery change letter failed", target.orderId, error)
    );
  }

  // Legacy orders still store deliveryFee separately: fold it into the lines.
  if (
    (method === "ADDRESS" || method === "TERMINAL") &&
    order?.deliveryPaidByRecipient === false &&
    (order?.deliveryFee ?? 0) > 0
  ) {
    await absorbDeliveryFee(prisma, target.orderId, method, order.managerId);
  }

  revalidateOrders();
  return { ok: true };}

/**
 * Delivery days changed in CRM for ADDRESS/TERMINAL lines. Applies the same
 * number of days to every active line of the order that uses the same
 * delivery method as the edited line.
 */
export async function updateDeliveryDays(
  itemId: string,
  days: number,
  scope: LineScope = "item"
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const target = await targetLines(itemId, scope);
  if (!target) return { ok: false, error: "Позиция не найдена" };
  const assignmentDenied = await assignedOrderDenied(target.orderId);
  if (assignmentDenied) return assignmentDenied;

  const item = await prisma.orderItem.findUnique({
    where: { id: itemId },
    select: { deliveryMethod: true },
  });
  if (!item?.deliveryMethod) return { ok: false, error: "Не указан способ доставки" };

  await prisma.orderItem.updateMany({
    where: { id: { in: target.ids }, deliveryMethod: item.deliveryMethod },
    data: { deliveryDays: Math.max(0, days) },
  });
  revalidateOrders();
  return { ok: true };
}

/**
 * Owner-only: removes the delivery fee line from an order when the shop pays
 * for delivery. Recalculates the order total and drops the matching extra cost.
 */
export async function removeOrderDeliveryFee(orderId: string): Promise<ActionResult> {
  const denied = await ownerOnly();
  if (denied) return denied;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { deliveryFee: true, deliveryPaidByRecipient: true },
  });
  if (!order) return { ok: false, error: "Заказ не найден" };
  if (order.deliveryPaidByRecipient !== false) return { ok: false, error: "Доставка оплачивается получателем" };
  if (order.deliveryFee <= 0) return { ok: false, error: "Стоимость доставки уже удалена" };

  await prisma.$transaction([
    prisma.order.update({ where: { id: orderId }, data: { deliveryFee: 0 } }),
    prisma.extraCost.deleteMany({ where: { orderId, serviceId: DELIVERY_SERVICE_ID } }),
  ]);
  await refreshOrder(prisma, orderId);
  revalidateOrders();
  return { ok: true };
}

export async function cancelOrderAsStaff(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const assignmentDenied = await assignedOrderDenied(id);
  if (assignmentDenied) return assignmentDenied;
  const items = await prisma.orderItem.findMany({ where: { orderId: id }, select: { id: true } });
  await setLineStatuses(
    id,
    items.map((i) => ({ itemId: i.id, status: "CANCELLED" as const })),
    { notify: true }
  );
  revalidateOrders();
  return { ok: true };
}

export async function listOrderDocuments(orderId: string, category: OrderDocumentCategory) {
  await requireSection("crm.orders", "view");
  return prisma.orderDocument.findMany({
    where: { orderId, category },
    orderBy: { uploadedAt: "desc" },
  });
}

export async function uploadOrderDocument(formData: FormData): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;

  const orderId = String(formData.get("orderId") ?? "");
  const category = String(formData.get("category") ?? "");
  const file = formData.get("file");

  if (!orderId) return { ok: false, error: "Не указан заказ" };
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;
  if (!Object.values(OrderDocumentCategory).includes(category as OrderDocumentCategory)) {
    return { ok: false, error: "Некорректная категория" };
  }
  if (!(file instanceof File)) {
    return { ok: false, error: "Файл не выбран" };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { ok: false, error: "Файл слишком большой (максимум 20 МБ)" };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const fileUrl = await uploadOrderDocumentFile(orderId, category, buffer, file.name);

  await prisma.orderDocument.create({
    data: { orderId, category: category as OrderDocumentCategory, fileName: file.name, fileUrl },
  });

  revalidatePath("/admin/crm/orders");
  return { ok: true };
}

/** «Сформировать счёт»: the invoice is written to 1С and its PDF goes into «Счета». */
export async function issueInvoice(orderId: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;
  try {
    const issued = await issueOrderInvoice(String(orderId));
    return { ok: true, message: `Счёт № ${issued.number} записан в 1С и вложен в заказ` };
  } catch (error) {
    console.error("[invoice]", error);
    return { ok: false, error: error instanceof Error ? error.message : "Не удалось сформировать счёт" };
  }
}

export async function deleteOrderDocument(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;

  const doc = await prisma.orderDocument.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "Файл не найден" };
  const assignmentDenied = await assignedOrderDenied(doc.orderId);
  if (assignmentDenied) return assignmentDenied;

  await deleteOrderDocumentFile(doc.fileUrl);
  await prisma.orderDocument.delete({ where: { id } });
  revalidatePath("/admin/crm/orders");
  return { ok: true };
}

// ---- Deleting (owner only) -------------------------------------------------------------

/** Supplier order lines not yet ordered go with the customer line they were for. */
const UNORDERED_SUPPLIER_STATUSES = ["TO_CHECK", "REQUESTED", "CHECKED", "TO_ORDER"] as const;

/**
 * Removes order lines as if they had never been there: shipped goods go back
 * on stock, unordered supplier lines and the order's files go too.
 */
async function removeLines(orderId: string, itemIds: string[] | "all") {
  const items = await prisma.orderItem.findMany({
    where: { orderId, ...(itemIds === "all" ? {} : { id: { in: itemIds } }) },
    select: { id: true, productId: true, quantity: true, stockWrittenOff: true },
  });
  const ids = items.map((i) => i.id);
  const remaining = itemIds === "all" ? 0 : await prisma.orderItem.count({ where: { orderId, id: { notIn: ids } } });
  const wholeOrder = remaining === 0;
  const docs = wholeOrder ? await prisma.orderDocument.findMany({ where: { orderId }, select: { fileUrl: true } }) : [];

  await prisma.$transaction(async (tx) => {
    for (const i of items) {
      if (i.stockWrittenOff) await tx.product.update({ where: { id: i.productId }, data: { stock: { increment: i.quantity } } });
    }
    await tx.supplierOrderLine.deleteMany({ where: { orderItemId: { in: ids }, status: { in: [...UNORDERED_SUPPLIER_STATUSES] } } });
    if (wholeOrder) {
      await tx.payment.deleteMany({ where: { orderId } });
      await tx.order.delete({ where: { id: orderId } });
    } else {
      await tx.orderItem.deleteMany({ where: { id: { in: ids } } });
      await refreshOrder(tx, orderId);
    }
  });
  await Promise.all(docs.map((d) => deleteOrderDocumentFile(d.fileUrl)));
  // Stock that came back (or reserves let go) may serve lines waiting for supply.
  await releaseAwaitingSupply([...new Set(items.map((i) => i.productId))]);
  revalidateOrders();
}

/** Владелец: the whole order. */
export async function deleteOrderAsOwner(orderId: string): Promise<ActionResult> {
  const denied = await ownerOnly();
  if (denied) return denied;
  if (!(await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } }))) {
    return { ok: false, error: "Заказ не найден" };
  }
  await removeLines(orderId, "all");
  return { ok: true };
}

/** Владелец: one line; the last one takes the order with it. */
export async function deleteOrderLineAsOwner(itemId: string): Promise<ActionResult> {
  const denied = await ownerOnly();
  if (denied) return denied;
  const item = await prisma.orderItem.findUnique({ where: { id: itemId }, select: { orderId: true } });
  if (!item) return { ok: false, error: "Позиция не найдена" };
  await removeLines(item.orderId, [itemId]);
  return { ok: true };
}

/** «Менеджер» of an order -- whose sale it is in Отчёты → Бонусы. */
export async function updateOrderManager(orderId: string, managerId: string | null): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const ownerDenied = await ownerOnly();
  if (ownerDenied) return ownerDenied;
  if (managerId) {
    const employee = await prisma.user.findUnique({ where: { id: managerId }, select: { role: true } });
    if (!employee || employee.role === "CUSTOMER" || employee.role === "DRIVER") return { ok: false, error: "Сотрудник не найден" };
  }
  await prisma.order.update({ where: { id: orderId }, data: { managerId } });
  revalidatePath("/admin/crm/orders");
  revalidatePath("/admin/reports/bonuses");
  return { ok: true };
}

const PRICE_TYPES: CompanyPriceType[] = ["RETAIL", "WHOLESALE", "DEALER", "TENDER", "INDIVIDUAL"];

export async function updateOrderPriceTier(
  orderId: string,
  priceType: CompanyPriceType,
  individualMarkup?: number
): Promise<ActionResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;
  if (!PRICE_TYPES.includes(priceType)) return { ok: false, error: "Некорректный тип цен" };
  if (priceType === "INDIVIDUAL" && (individualMarkup === undefined || individualMarkup < 0)) {
    return { ok: false, error: "Укажите наценку для индивидуального типа цен" };
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      buyerCompanyId: true,
      userId: true,
      items: {
        where: { status: { not: "CANCELLED" }, paid: false },
        select: {
          id: true,
          priceSnapshot: true,
          productId: true,
          offerId: true,
          product: { select: { price: true, pricing: { select: { purchasePrice: true, retailPrice: true, dealerPrice: true, tenderPrice: true } } } },
        },
      },
    },
  });
  if (!order) return { ok: false, error: "Заказ не найден" };

  let companyId = order.buyerCompanyId;
  if (!companyId && order.userId) {
    const user = await prisma.user.findUnique({ where: { id: order.userId }, select: { companyId: true } });
    companyId = user?.companyId ?? null;
  }
  if (!companyId) return { ok: false, error: "Заказ не привязан к компании" };

  let markup: number | null = null;
  if (priceType === "INDIVIDUAL") {
    markup = individualMarkup!;
  } else if (priceType === "TENDER") {
    const settings = await prisma.priceSettings.findUnique({ where: { id: 1 }, select: { tenderMarkup: true } });
    markup = settings?.tenderMarkup ?? 50;
  }
  const tier: PriceTier = { type: priceType, markup };

  const updates: { id: string; priceSnapshot: number }[] = [];
  for (const item of order.items) {
    if (!item.product) continue;
    const newPrice = tierPrice(item.product, tier);
    if (newPrice !== item.priceSnapshot) {
      updates.push({ id: item.id, priceSnapshot: newPrice });
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.company.update({
      where: { id: companyId! },
      data: { priceType, ...(priceType === "INDIVIDUAL" ? { individualMarkup: markup } : { individualMarkup: null }) },
    });
    for (const u of updates) {
      await tx.orderItem.update({ where: { id: u.id }, data: { priceSnapshot: u.priceSnapshot } });
    }
  });

  await applyOrderSurcharges(orderId);
  await refreshOrder(prisma, orderId);
  revalidateOrders();
  return { ok: true };
}

const MAX_SHEET_ROWS = 20000;

/** «Выгрузка» in Заказы: the listed order lines as an Excel file. */
export async function exportOrders(itemIds: string[]): Promise<SheetResult> {
  const denied = await accessDenied("crm.orders", "view");
  if (denied) return denied;
  if (!itemIds.length) return { ok: false, error: "Нет позиций для выгрузки" };
  if (itemIds.length > MAX_SHEET_ROWS) return { ok: false, error: "Слишком много позиций" };

  const items = await prisma.orderItem.findMany({
    where: { id: { in: itemIds } },
    include: {
      product: { select: { brand: true, name: true, sku: true } },
      order: { select: { deliveryDate: true } },
      supplierOrderLines: {
        select: { price: true, quantity: true, deliveryDays: true, purchase: { select: { sentAt: true } } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: { id: "asc" },
  });

  const selectedOffers = await prisma.supplierOffer.findMany({
    where: { productId: { in: items.map((i) => i.productId).filter(Boolean) as string[] }, selected: true },
    select: { productId: true, quality: true },
  });
  const qualityOf = new Map(selectedOffers.map((o) => [o.productId, o.quality]));

  const byId = new Map(items.map((i) => [i.id, i]));
  let no = 0;
  const rows = itemIds.flatMap((id) => {
    const item = byId.get(id);
    if (!item) return [];
    no++;
    const sol = item.supplierOrderLines[0];
    let deliveryDate = item.order.deliveryDate;
    if (sol && sol.deliveryDays != null) {
      const base = sol.purchase?.sentAt ?? new Date();
      deliveryDate = new Date(base.getTime() + sol.deliveryDays * 24 * 60 * 60 * 1000);
    }
    return [{
      no,
      brand: item.product?.brand ?? null,
      name: item.nameSnapshot,
      sku: item.product?.sku ?? null,
      quantity: item.quantity,
      price: item.priceSnapshot,
      total: item.priceSnapshot * item.quantity,
      deliveryDate,
      quality: qualityOf.get(item.productId ?? "") ?? null,
    }];
  });

  return { ok: true, base64: customerOrderSheetBase64(rows), fileName: orderSheetFileName("Заказы") };
}
