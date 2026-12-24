"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma, type OrderStatus } from "@prisma/client";
import { RESERVE_STATUSES } from "@/lib/validators/orders";
import { prisma } from "@/lib/prisma";
import { accessDenied, getMyAccess, requireSection } from "@/lib/access-server";
import { orderMissingFromSuppliers, releaseAwaitingSupply } from "@/lib/order-status";
import { selectOffer } from "@/lib/supplier-offers";
import { productSchema, type ProductInput } from "@/lib/validators/product";
import { buildProductSlug } from "@/lib/slug";
import { applyMarkup } from "@/lib/pricing";
import { getMarkups } from "@/lib/price-settings";

export type ActionResult = { ok: true } | { ok: false; error: string };

function toProductData(data: ProductInput) {
  const attributes: Prisma.InputJsonObject = {
    ...(data.machineType ? { machineType: data.machineType } : {}),
    ...(data.compatibleWith.length > 0
      ? { compatibleWith: data.compatibleWith }
      : {}),
  };

  return {
    sku: data.sku,
    name: data.name,
    slug: buildProductSlug(data.brand, data.sku),
    description: data.description,
    metaTitle: data.metaTitle,
    metaDescription: data.metaDescription,
    h1: data.h1,
    price: data.price,
    stock: data.stock,
    categoryId: data.categoryId,
    // «— не указан —» clears it (undefined would keep the old one).
    brand: data.brand || null,
    images: data.images,
    isActive: data.isActive,
    noOffer: data.noOffer,
    attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
  };
}

function firstOffer(data: ProductInput) {
  return {
    supplierId: data.supplierId || null,
    price: data.purchasePrice,
    deliveryDays: data.deliveryDays ?? null,
    quality: data.quality || null,
    selected: !data.noOffer,
    noOffer: data.noOffer,
  };
}

async function toPricingData(data: ProductInput) {
  const { tenderMarkup } = await getMarkups();
  return {
    purchasePrice: data.purchasePrice,
    retailPrice: data.retailPrice,
    dealerPrice: data.dealerPrice,
    tenderPrice: data.purchasePrice > 0 ? applyMarkup(data.purchasePrice, tenderMarkup) : 0,
    supplierId: data.supplierId || null,
  };
}

export async function createProduct(input: ProductInput): Promise<ActionResult> {
  const denied = await accessDenied("crm.products");
  if (denied) return denied;

  const parsed = productSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }

  if (!parsed.data.noOffer && !parsed.data.supplierId) {
    return { ok: false, error: "Укажите поставщика (вкладка «Цены»)" };
  }
  if (!parsed.data.noOffer && parsed.data.purchasePrice <= 0) {
    return { ok: false, error: "Укажите закупочную цену (вкладка «Цены»)" };
  }
  if (parsed.data.noOffer) {
    parsed.data.price = 0;
    parsed.data.purchasePrice = 0;
    parsed.data.retailPrice = 0;
    parsed.data.dealerPrice = 0;
  }
  const slug = buildProductSlug(parsed.data.brand, parsed.data.sku);
  const existing = await prisma.product.findFirst({
    where: { OR: [{ sku: parsed.data.sku }, { slug }] },
  });
  if (existing) {
    return { ok: false, error: "Товар с таким артикулом уже существует" };
  }

  await prisma.product.create({
    data: {
      ...toProductData(parsed.data),
      pricing: { create: await toPricingData(parsed.data) },
      offers: { create: firstOffer(parsed.data) },
    },
  });

  revalidatePath("/admin/crm/products");
  revalidatePath("/shop");
  revalidatePath("/shop/cart");
  redirect("/admin/crm/products");
}

export async function updateProduct(
  id: string,
  input: ProductInput
): Promise<ActionResult> {
  const denied = await accessDenied("crm.products");
  if (denied) return denied;
  const current = await prisma.product.findUnique({
    where: { id },
    select: { stock: true, pendingRegistration: true },
  });
  if (!current) return { ok: false, error: "Товар не найден" };
  if (current.pendingRegistration && (await getMyAccess())?.role !== "OWNER") {
    return { ok: false, error: "Зарегистрировать номенклатуру может только владелец" };
  }

  const parsed = productSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }
  if (current.pendingRegistration && parsed.data.name === "Регистрация номенклатуры") {
    return { ok: false, error: "Укажите наименование зарегистрированного товара" };
  }

  // With supplier offers, the purchase price is the selected offer's -- not
  // whatever the form sent.
  const offers = await prisma.supplierOffer.findMany({ where: { productId: id } });
  const chosen =
    offers.find((o) => o.id === parsed.data.selectedOfferId && !o.noOffer) ??
    offers.find((o) => o.selected && !o.noOffer) ??
    offers.find((o) => !o.noOffer);
  if (parsed.data.noOffer && offers.some((offer) => !offer.noOffer)) {
    return { ok: false, error: "Выберите предложение с ценой или отметьте все предложения как отсутствующие в разделе «Проценка»" };
  }
  if (parsed.data.noOffer) {
    parsed.data.price = 0;
    parsed.data.purchasePrice = 0;
    parsed.data.retailPrice = 0;
    parsed.data.dealerPrice = 0;
    parsed.data.supplierId = undefined;
  } else if (chosen) {
    parsed.data.purchasePrice = chosen.price;
    parsed.data.supplierId = chosen.supplierId ?? undefined;
  } else if (offers.some((offer) => !offer.noOffer)) {
    return { ok: false, error: "Сначала укажите предложение с ценой в разделе «Проценка»" };
  }

  if (current.pendingRegistration && !parsed.data.noOffer && (!parsed.data.supplierId || parsed.data.purchasePrice <= 0)) {
    return { ok: false, error: "Для регистрации укажите поставщика и закупочную цену" };
  }
  if (!parsed.data.noOffer && parsed.data.isActive && (parsed.data.purchasePrice <= 0 || parsed.data.price <= 0)) {
    return { ok: false, error: "Чтобы товар был активен, укажите закупочную и оптовую цену (вкладка «Цены»)" };
  }

  const slug = buildProductSlug(parsed.data.brand, parsed.data.sku);
  const conflict = await prisma.product.findFirst({
    where: {
      OR: [{ sku: parsed.data.sku }, { slug }],
      NOT: { id },
    },
  });
  if (conflict) {
    return { ok: false, error: "Товар с таким артикулом уже существует" };
  }

  const restocked = parsed.data.stock > current.stock;

  await prisma.product.update({
    where: { id },
    data: {
      ...toProductData(parsed.data),
      pendingRegistration: false,
      ...(restocked ? { newArrivalAt: new Date() } : {}),
      pricing: {
        upsert: { create: await toPricingData(parsed.data), update: await toPricingData(parsed.data) },
      },
    },
  });
  if (parsed.data.noOffer) {
    await prisma.supplierOffer.updateMany({ where: { productId: id }, data: { selected: false } });
    if (!offers.length) {
      await prisma.supplierOffer.create({ data: { productId: id, ...firstOffer(parsed.data) } });
    }
  } else if (chosen && !chosen.selected) {
    await selectOffer(prisma, id, chosen.id);
  } else if (!chosen && (parsed.data.supplierId || parsed.data.purchasePrice > 0)) {
    await prisma.supplierOffer.create({ data: { productId: id, ...firstOffer(parsed.data) } });
  }
  if (restocked) await releaseAwaitingSupply([id]);
  if (current.pendingRegistration) {
    const affectedOrders = await prisma.orderItem.findMany({
      where: { productId: id, status: { in: ["CHECKING", "IN_PROGRESS"] } },
      select: { orderId: true },
      distinct: ["orderId"],
    });
    await prisma.orderItem.updateMany({
      where: { productId: id, nameSnapshot: "Регистрация номенклатуры" },
      data: { nameSnapshot: parsed.data.name },
    });
    await Promise.all(affectedOrders.map(({ orderId }) => orderMissingFromSuppliers(orderId, [id])));
  }

  revalidatePath("/admin/crm/products");
  revalidatePath("/admin/crm/orders");
  revalidatePath("/shop");
  revalidatePath("/shop/cart");
  redirect("/admin/crm/products");
}

export async function toggleProductActive(
  id: string,
  isActive: boolean
): Promise<ActionResult> {
  const denied = await accessDenied("crm.products");
  if (denied) return denied;
  if (isActive) {
    // Products imported from 1С arrive with price 0 -- they must not go on sale for free.
    const product = await prisma.product.findUnique({
      where: { id },
      select: { price: true, pendingRegistration: true, category: { select: { name: true, isActive: true } }, offers: { select: { noOffer: true } } },
    });
    if (product?.pendingRegistration) {
      return { ok: false, error: "Сначала зарегистрируйте номенклатуру в карточке товара" };
    }
    const noOffer = product?.offers.length && product.offers.every((offer) => offer.noOffer);
    if (!product || (product.price <= 0 && !noOffer)) {
      return { ok: false, error: "Сначала укажите цены в карточке товара" };
    }
    if (!product.category.isActive) {
      return { ok: false, error: `Категория «${product.category.name}» скрыта с сайта — сначала включите её` };
    }
  }
  await prisma.product.update({ where: { id }, data: { isActive } });
  revalidatePath("/admin/crm/products");
  revalidatePath("/shop");
  revalidatePath("/shop/cart");
  return { ok: true };
}

export type ProductDocumentLine = {
  orderNumber: string;
  status: OrderStatus;
  quantity: number;
  date: Date;
};

/** Customer orders holding this product in reserve (CRM → Товары, "Резерв"). */
export async function listProductReserve(productId: string): Promise<ProductDocumentLine[]> {
  await requireSection("crm.products", "view");
  const lines = await prisma.orderItem.findMany({
    where: { productId, status: { in: RESERVE_STATUSES } },
    select: { quantity: true, status: true, order: { select: { orderNumber: true, createdAt: true } } },
    orderBy: { order: { createdAt: "asc" } },
  });
  return lines.map((l) => ({
    orderNumber: l.order.orderNumber,
    status: l.status,
    quantity: l.quantity,
    date: l.order.createdAt,
  }));
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  const denied = await accessDenied("crm.products");
  if (denied) return denied;
  const product = await prisma.product.findUnique({
    where: { id },
    select: { pendingRegistration: true },
  });
  if (!product) return { ok: false, error: "Товар не найден" };
  if (product.pendingRegistration && (await getMyAccess())?.role !== "OWNER") {
    return { ok: false, error: "Удалять заявки на регистрацию может только владелец" };
  }

  const orderItemCount = await prisma.orderItem.count({ where: { productId: id } });
  if (orderItemCount > 0) {
    return {
      ok: false,
      error: "Нельзя удалить товар, по которому есть заказы. Деактивируйте его вместо удаления.",
    };
  }

  await prisma.product.delete({ where: { id } });
  revalidatePath("/admin/crm/products");
  revalidatePath("/shop");
  revalidatePath("/shop/cart");
  return { ok: true };
}
