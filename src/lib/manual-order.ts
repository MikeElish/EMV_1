import "server-only";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateOrderNumber } from "@/lib/order-number-db";
import { aggregateOrderStatus, initialLineStatuses, orderMissingFromSuppliers } from "@/lib/order-status";
import { deliveryMethodFromNote } from "@/lib/delivery";
import { applyOrderSurcharges } from "@/lib/order-surcharge";
import { createOrderTask } from "@/lib/task-automation";
import { createDeliveryExtraCost, deliveryFeeForMethod } from "@/lib/delivery-fee";
import { distributeByValue } from "@/lib/delivery-fee-distribution";
import {
  manualOrderSchema,
  ownCompanyManualOrderSchema,
  type ManualOrderInput,
  type ManualOrderRecordInput,
} from "@/lib/validators/manual-order";

export type ManualOrderResult = { ok: true; orderNumber: string } | { ok: false; error: string };

/**
 * «Новый заказ» of the staff: the order window and the Claude connector
 * (src/lib/mcp) both end here, after checking who may do it.
 */
export async function createManualOrderRecord(input: ManualOrderRecordInput, creatorId: string | null = null): Promise<ManualOrderResult> {
  const parsed = manualOrderSchema.safeParse(input);
  let orderInput: ManualOrderInput;
  if (parsed.success) {
    orderInput = parsed.data;
  } else {
    const companyId = input.companyId;
    const company = companyId
      ? await prisma.company.findUnique({ where: { id: companyId }, select: { isOwn: true } })
      : null;
    if (!company?.isOwn) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
    }
    const ownParsed = ownCompanyManualOrderSchema.safeParse(input);
    if (!ownParsed.success) {
      return { ok: false, error: ownParsed.error.issues[0]?.message ?? "Некорректные данные" };
    }
    orderInput = ownParsed.data;
  }
  const { customerId, companyId, customerName, customerPhone, customerEmail, deliveryNote, comment, deliveryPaidByRecipient } = orderInput;
  let { items } = orderInput;

  let deferred = false;
  // Отчёты → Бонусы: the client company's manager, else whoever makes it.
  let managerId = creatorId;
  let customerUserId: string | null = null;
  let buyerCompanyId: string | null = null;
  if (customerId) {
    const customer = await prisma.user.findUnique({
      where: { id: customerId },
      select: { role: true, company: { select: { id: true, paymentType: true, managerId: true } } },
    });
    if (customer?.role !== "CUSTOMER") return { ok: false, error: "Покупатель не найден" };
    deferred = customer.company?.paymentType === "DEFERRED";
    managerId = customer.company?.managerId ?? managerId;
    customerUserId = customerId;
    buyerCompanyId = customer.company?.id ?? null;
  } else if (companyId) {
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true, isOwn: true, paymentType: true, managerId: true },
    });
    if (!company) return { ok: false, error: "Компания не найдена" };
    buyerCompanyId = company.id;
    deferred = company.paymentType === "DEFERRED";
    managerId = company.managerId ?? managerId;
    // Tie the order to the company's pinned customer (if any) so it shows
    // up under «Мои заказы» and in the company's balance.
    if (!company.isOwn) {
      const pinned = await prisma.user.findFirst({
        where: { companyId, role: "CUSTOMER" },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      customerUserId = pinned?.id ?? null;
    }
  }

  const productIds = [...new Set(items.map((i) => i.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, name: true },
  });
  if (products.length !== productIds.length) {
    return { ok: false, error: "Часть товаров не найдена — обновите окно заказа" };
  }
  const selectedOfferIds = [...new Set(items.flatMap((item) => item.offerId ? [item.offerId] : []))];
  if (selectedOfferIds.length) {
    const offers = await prisma.supplierOffer.findMany({
      where: {
        id: { in: selectedOfferIds },
        noOffer: false,
        price: { gt: 0 },
        supplierId: { not: null },
        supplier: { is: { isOwn: false } },
      },
      select: { id: true, productId: true },
    });
    const offerById = new Map(offers.map((offer) => [offer.id, offer]));
    if (items.some((item) => item.offerId && offerById.get(item.offerId)?.productId !== item.productId)) {
      return { ok: false, error: "Выбранное предложение поставщика больше недоступно — обновите заказ" };
    }
  }
  const nameById = new Map(products.map((p) => [p.id, p.name]));

  const deliveryMethod = deliveryMethodFromNote(deliveryNote);
  let deliveryFee = 0;
  if (!deliveryPaidByRecipient && (deliveryMethod === "ADDRESS" || deliveryMethod === "TERMINAL")) {
    deliveryFee = deliveryFeeForMethod(deliveryMethod);
    const feeDistribution = distributeByValue(
      items.map((i) => ({ id: i.productId, quantity: i.quantity, priceSnapshot: i.price, status: "CHECKING" })),
      deliveryFee
    );
    const feeByProduct = new Map(feeDistribution.map((d) => [d.itemId, d.priceSnapshot]));
    items = items.map((i) => ({ ...i, price: feeByProduct.get(i.productId) ?? i.price }));
  }

  const statuses = await initialLineStatuses(items, deferred);

  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNumber = await generateOrderNumber();
    try {
      const created = await prisma.order.create({
        data: {
          orderNumber,
          customerName,
          customerPhone,
          customerEmail: customerEmail || null,
          deliveryNote: deliveryNote || null,
          comment: comment || null,
          deliveryPaidByRecipient,
          totalAmount: items.reduce((sum, i) => sum + BigInt(i.price) * BigInt(i.quantity), BigInt(0)),
          deliveryFee: 0,
          userId: customerUserId || null,
          buyerCompanyId,
          managerId,
          deferred,
          status: aggregateOrderStatus(statuses),
          items: {
            create: items.map((i, index) => ({
              productId: i.productId,
              offerId: i.offerId || null,
              nameSnapshot: nameById.get(i.productId)!,
              priceSnapshot: i.price,
              quantity: i.quantity,
              status: statuses[index],
              deferred,
              deliveryMethod: deliveryMethodFromNote(deliveryNote),
            })),
          },
        },
      });

      await orderMissingFromSuppliers(created.id);
      await applyOrderSurcharges(created.id);
      if (deliveryFee > 0) {
        await createDeliveryExtraCost(prisma, created.id, deliveryFee, managerId);
      }
      await createOrderTask(created.id);
      revalidatePath("/admin/crm/orders");
      revalidatePath("/admin/warehouse/replenishment");
      revalidatePath("/admin/crm/supplier-orders");
      revalidatePath("/shop/orders");
      return { ok: true, orderNumber };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002" &&
        Array.isArray((error.meta as { target?: unknown })?.target) &&
        (error.meta as { target?: string[] }).target?.includes("orderNumber") &&
        attempt < 4
      ) {
        continue;
      }
      throw error;
    }
  }

  return { ok: false, error: "Не удалось получить уникальный номер заказа — попробуйте ещё раз" };
}
