"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { checkoutSchema, type CheckoutInput } from "@/lib/validators/checkout";
import { getAdminSession } from "@/lib/session";
import { generateOrderNumber } from "@/lib/order-number-db";
import { needsEmailVerification } from "@/lib/email-verification";
import { aggregateOrderStatus, initialLineStatuses, orderMissingFromSuppliers } from "@/lib/order-status";
import { getShopOffers } from "@/lib/supplier-offers";
import { deliveryMethodFromNote } from "@/lib/delivery";
import { sessionPriceTier } from "@/lib/customer-pricing";
import { tierPrice } from "@/lib/pricing";
import { applyOrderSurcharges, quoteSurcharges } from "@/lib/order-surcharge";
import { createOrderTask } from "@/lib/task-automation";
import { createDeliveryExtraCost, deliveryFeeForMethod } from "@/lib/delivery-fee";
import { distributeByValue } from "@/lib/delivery-fee-distribution";

export type CheckoutResult =
  | { ok: true; orderNumber: string }
  | { ok: false; error: string };

type CartLine = { productId: string; nameSnapshot: string; priceSnapshot: number; quantity: number; offerId?: string };

/** The cart at the prices charged: the client's «Тип цен» and picked offers, worked out here, never taken from the browser. */
async function priceCart(items: CheckoutInput["items"]): Promise<{ ok: true; lines: CartLine[] } | { ok: false; error: string }> {
  const productIds = items.map((i) => i.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, isActive: true },
    include: { pricing: { select: { purchasePrice: true, retailPrice: true, dealerPrice: true, tenderPrice: true } } },
  });
  // A client company's «Тип цен» (Розница / Дилер / Индивидуальный) is charged here, never taken from the browser.
  const tier = await sessionPriceTier();

  if (products.length !== new Set(productIds).size) {
    return { ok: false, error: "Часть товаров в корзине больше недоступна" };
  }

  const productById = new Map(products.map((p) => [p.id, p]));
  // A picked supplier offer is charged at its own site price -- worked out
  // here, never taken from the browser.
  const offers = await getShopOffers(items.filter((i) => i.offerId).map((i) => i.productId), tier);

  const orderItemsData: CartLine[] = [];
  for (const item of items) {
    const product = productById.get(item.productId)!;
    let price = tierPrice(product, tier);
    let offerId: string | undefined;
    if (item.offerId) {
      const offer = offers[item.productId]?.find((o) => o.id === item.offerId);
      if (!offer) return { ok: false, error: `Предложение по «${product.name}» изменилось — обновите корзину` };
      price = offer.price;
      offerId = offer.id;
    }
    orderItemsData.push({
      productId: product.id,
      nameSnapshot: product.name,
      priceSnapshot: price,
      quantity: item.quantity,
      ...(offerId ? { offerId } : {}),
    });
  }
  return { ok: true, lines: orderItemsData };
}

export type CheckoutQuote = { ok: true; surcharges: number[]; surchargeTotal: number } | { ok: false; error: string };

/** «Оформление заказа»: what the lines «Под заказ» add (src/lib/order-surcharge.ts), per cart line and in all. */
export async function quoteCheckout(items: CheckoutInput["items"]): Promise<CheckoutQuote> {
  const parsed = checkoutSchema.shape.items.safeParse(items);
  if (!parsed.success) return { ok: false, error: "Корзина пуста" };
  const priced = await priceCart(parsed.data);
  if (!priced.ok) return priced;
  const surcharges = await quoteSurcharges(priced.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, price: l.priceSnapshot, offerId: l.offerId })));
  return { ok: true, surcharges, surchargeTotal: surcharges.reduce((s, x, n) => s + x * priced.lines[n].quantity, 0) };
}

export async function createOrder(
  input: CheckoutInput
): Promise<CheckoutResult> {
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }
  const { customerName, customerPhone, customerEmail, deliveryNote, items, termsAccepted, deliveryPaidByRecipient } =
    parsed.data;
  const priced = await priceCart(items);
  if (!priced.ok) return priced;
  let orderItemsData = priced.lines;
  let totalAmount = orderItemsData.reduce((s, l) => s + BigInt(l.priceSnapshot) * BigInt(l.quantity), BigInt(0));

  const deliveryMethod = deliveryMethodFromNote(deliveryNote);
  let deliveryFee = 0;
  if (!deliveryPaidByRecipient && (deliveryMethod === "ADDRESS" || deliveryMethod === "TERMINAL")) {
    deliveryFee = deliveryFeeForMethod(deliveryMethod);
    const feeDistribution = distributeByValue(
      orderItemsData.map((l) => ({ id: l.productId, quantity: l.quantity, priceSnapshot: l.priceSnapshot, status: "CHECKING" })),
      deliveryFee
    );
    const feeByProduct = new Map(feeDistribution.map((d) => [d.itemId, d.priceSnapshot]));
    orderItemsData = orderItemsData.map((l) => ({
      ...l,
      priceSnapshot: feeByProduct.get(l.productId) ?? l.priceSnapshot,
    }));
  }
  totalAmount = orderItemsData.reduce((s, l) => s + BigInt(l.priceSnapshot) * BigInt(l.quantity), BigInt(0));

  // Guest checkout stays the default -- if the shopper happens to be logged
  // in as a Покупатель at the moment of checkout, the order is silently
  // linked to their account so it shows up under "Мои заказы".
  const session = await getAdminSession();
  const userId = session?.role === "CUSTOMER" ? session.userId : null;

  let deferred = false;
  let privateCustomer = true;
  // Отчёты → Бонусы: the sale of the client company's manager.
  let managerId: string | null = null;
  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        role: true,
        email: true,
        phone: true,
        emailVerifiedAt: true,
        company: { select: { id: true, paymentType: true, managerId: true } },
      },
    });
    if (user && needsEmailVerification(user)) {
      return { ok: false, error: "Подтвердите электронную почту — код отправлен на ваш адрес" };
    }
    deferred = user?.company?.paymentType === "DEFERRED";
    privateCustomer = !user?.company;
    managerId = user?.company?.managerId ?? null;
    // First order of an account without a phone: remember it for next time.
    if (user && !user.phone) {
      await prisma.user.update({ where: { id: userId }, data: { phone: customerPhone } });
    }
  }

  // A private customer agrees to the terms of supply (a company gets them in its invoice).
  if (privateCustomer && !termsAccepted) return { ok: false, error: "Подтвердите согласие с условиями поставки" };

  // An unpriced line needs quote review unless it is out of stock; the
  // assigned employee moves an out-of-stock line on from «В работе».
  const statuses = (await initialLineStatuses(orderItemsData, deferred)).map((status, index) =>
    orderItemsData[index].priceSnapshot > 0 || status === "IN_PROGRESS" ? status : "CHECKING"
  );
  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNumber = await generateOrderNumber();
    try {
      const order = await prisma.order.create({
        data: {
          orderNumber,
          customerName,
          customerPhone,
          customerEmail,
          deliveryNote,
          totalAmount,
          deliveryFee: 0,
          deliveryPaidByRecipient,
          userId,
          deferred,
          termsAcceptedAt: privateCustomer ? new Date() : null,
          managerId,
          status: aggregateOrderStatus(statuses),
          items: {
            create: orderItemsData.map((item, i) => ({
              ...item,
              status: statuses[i],
              deferred,
              deliveryMethod: deliveryMethodFromNote(deliveryNote),
            })),
          },
        },
      });

      await orderMissingFromSuppliers(order.id);
      await applyOrderSurcharges(order.id);
      if (deliveryFee > 0) {
        await createDeliveryExtraCost(prisma, order.id, deliveryFee, managerId);
      }
      await createOrderTask(order.id);
      return { ok: true, orderNumber: order.orderNumber };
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
