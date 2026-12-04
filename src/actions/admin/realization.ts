"use server";

import { revalidatePath } from "next/cache";
import type { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessDenied, assignedOrderDenied } from "@/lib/access-server";
import { counterpartyRef, vatPercent } from "@/lib/onec-invoice";
import {
  findOneCRealizations,
  getOneCRealization,
  getOneCRealizationInvoiceNumber,
  usedOneCRealizationRefs,
} from "@/lib/onec-realization";
import { shipOrderLines } from "@/lib/order-shipment";
import { setLineStatuses } from "@/lib/order-status";
import { rebalanceReadyToShip } from "@/lib/order-stock-reservation";
import { syncStockFromOneC } from "@/lib/onec-stock";
import { uploadOrderDocumentFile } from "@/lib/order-document-storage";
import { renderUpdPdf } from "@/lib/upd-pdf";
import { dateText, noteAddress } from "@/lib/order-invoice";

export type RealizationResult = { ok: true; message: string } | { ok: false; error: string };
export type RealizationListResult =
  | { ok: true; realizations: { ref: string; number: string; date: Date; amount: number }[] }
  | { ok: false; error: string };

const MAX_FILE_SIZE = 20 * 1024 * 1024;

async function fileOf(formData: FormData) {
  const file = formData.get("updFile");
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > MAX_FILE_SIZE) throw new Error("Файл больше 20 МБ");
  return { name: file.name, content: Buffer.from(await file.arrayBuffer()) };
}

function revalidate() {
  revalidatePath("/admin/crm/orders");
  revalidatePath("/admin/warehouse");
  revalidatePath("/shop/orders");
}

const ACTIVE_STATUSES: OrderStatus[] = ["DONE", "CANCELLED"];

/** Realizations in 1С available for this order (same counterparty, not used yet). */
export async function getOrderRealizations(orderId: string): Promise<RealizationListResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;

  const order = await prisma.order.findFirst({
    where: { id: orderId, status: { notIn: ACTIVE_STATUSES } },
    include: {
      user: { select: { company: true } },
      buyerCompany: true,
      items: { select: { saleRef: true } },
    },
  });
  if (!order) return { ok: false, error: "Заказ не найден или уже завершён" };

  const company = order.buyerCompany ?? order.user?.company;
  if (!company) return { ok: false, error: "Не найден контрагент заказа" };
  if (!company.oneCRef && !company.inn) return { ok: false, error: "У контрагента нет ИНН / ссылки из 1С" };

  try {
    const buyerRef = await counterpartyRef(company);
    const [list, used] = await Promise.all([findOneCRealizations(buyerRef), usedOneCRealizationRefs()]);
    const ownRefs = new Set(order.items.map((i) => i.saleRef).filter(Boolean));
    return {
      ok: true,
      realizations: list
        .filter((r) => !used.has(r.ref) || ownRefs.has(r.ref))
        .map((r) => ({ ref: r.ref, number: r.number, date: r.date, amount: r.amount })),
    };
  } catch (error) {
    console.error("[realizations]", error);
    return { ok: false, error: error instanceof Error ? error.message : "Не удалось получить реализации из 1С" };
  }
}

/**
 * Processes a shipment linked to an existing 1С realization.
 * - Splits lines if partial quantities are shipped.
 * - Validates the selected realization against the shipment.
 * - Attaches the provided УПД file or generates it from the 1С data.
 */
export async function processOrderRealization(formData: FormData): Promise<RealizationResult> {
  const denied = await accessDenied("crm.orders");
  if (denied) return denied;

  const orderId = String(formData.get("orderId") ?? "");
  const saleRef = String(formData.get("saleRef") ?? "");
  const assignmentDenied = await assignedOrderDenied(orderId);
  if (assignmentDenied) return assignmentDenied;

  let quantities: Record<string, number> = {};
  try {
    quantities = JSON.parse(String(formData.get("quantities") ?? "{}"));
  } catch {
    quantities = {};
  }

  if (!saleRef) return { ok: false, error: "Выберите реализацию из 1С" };
  if (!Object.keys(quantities).length) return { ok: false, error: "Не выбрано позиций для отгрузки" };

  const order = await prisma.order.findFirst({
    where: { id: orderId, status: { notIn: ACTIVE_STATUSES } },
    include: {
      user: { select: { company: true } },
      buyerCompany: true,
      bankTransactions: { where: { incoming: true }, select: { documentNumber: true, date: true } },
      items: { select: { saleRef: true } },
    },
  });
  if (!order) return { ok: false, error: "Заказ не найден или уже завершён" };

  const company = order.buyerCompany ?? order.user?.company;
  if (!company) return { ok: false, error: "Не найден контрагент заказа" };

  try {
    const [buyerRef, realization, used] = await Promise.all([
      counterpartyRef(company),
      getOneCRealization(saleRef),
      usedOneCRealizationRefs(),
    ]);
    const ownRefs = new Set(order.items.map((i) => i.saleRef).filter(Boolean));
    if (used.has(realization.ref) && !ownRefs.has(realization.ref)) {
      return { ok: false, error: "Эта реализация уже привязана к другому заказу" };
    }

    // Fetch lines that will be shipped (must be READY_TO_SHIP).
    const items = await prisma.orderItem.findMany({
      where: { id: { in: Object.keys(quantities) }, orderId, status: "READY_TO_SHIP" },
      include: { product: { select: { id: true, sku: true, name: true, stock: true } } },
    });
    if (!items.length) return { ok: false, error: "В заказе нет позиций «Готов к отгрузке»" };

    // Build product -> oneC ref mapping and detect which products are managed in 1С.
    const productIds = items.map((i) => i.productId);
    const links = await prisma.oneCProductLink.findMany({ where: { productId: { in: productIds } } });
    const refByProduct = new Map(links.map((l) => [l.productId, l.ref]));
    const oneCProductIds = new Set(links.map((l) => l.productId));

    // Validate that the realization matches the shipment (include line bonuses).
    const shipTotal = items.reduce((sum, i) => {
      const shipQty = Math.max(0, Math.min(i.quantity, Number(quantities[i.id] ?? i.quantity)));
      const bonus = i.quantity ? Math.round(i.bonus * (shipQty / i.quantity)) : i.bonus;
      return sum + i.priceSnapshot * shipQty + bonus;
    }, 0);
    if (Math.abs(shipTotal - realization.amount) > 100) {
      return {
        ok: false,
        error: `Сумма реализации в 1С (${(realization.amount / 100).toLocaleString("ru-RU")} ₽) не совпадает с суммой отгрузки (${(shipTotal / 100).toLocaleString("ru-RU")} ₽)`,
      };
    }

    for (const item of items) {
      const shipQty = Math.max(0, Math.min(item.quantity, Number(quantities[item.id] ?? item.quantity)));
      if (shipQty === 0) continue;
      const itemRef = refByProduct.get(item.productId);
      const matching = realization.lines.filter((l) => !itemRef || l.itemRef === itemRef);
      const realizedQty = matching.reduce((s, l) => s + l.quantity, 0);
      if (realizedQty < shipQty) {
        return { ok: false, error: `В реализации 1С недостаточно позиции «${item.nameSnapshot}» (${realizedQty} шт. в 1С, отгружаем ${shipQty})` };
      }
    }

    // Perform the shipment. For products linked to 1С we skip the site-side
    // stock write-off because 1С has already posted the realization; we sync
    // the actual balances from 1С afterwards.
    const { shippedItemIds, remainderItemIds } = await shipOrderLines(orderId, quantities, {
      createSupplierLinesForRemainder: true,
      skipStockFor: oneCProductIds,
    });

    // Link shipped items to the 1С realization.
    await prisma.orderItem.updateMany({ where: { id: { in: shippedItemIds } }, data: { saleRef: realization.ref } });

    // Store UPD: uploaded file takes precedence; otherwise generate from 1С.
    const uploaded = await fileOf(formData);
    if (uploaded) {
      const fileUrl = await uploadOrderDocumentFile(orderId, "UPD", uploaded.content, uploaded.name);
      await prisma.orderDocument.create({ data: { orderId, category: "UPD", fileName: uploaded.name, fileUrl } });
    } else {
      await generateUpdFromRealization(order, company, realization, items, quantities);
    }

    // Record handover metadata.
    await prisma.order.update({
      where: { id: orderId },
      data: { handover: "Выдан", handoverAt: realization.date, handoverNote: `Реализация 1С № ${realization.number}` },
    });

    // Pull actual stock from 1С, then rebalance reservations across all
    // orders for the affected products and create supplier lines for any
    // current-order remainders that are still awaiting supply.
    if (oneCProductIds.size) {
      try {
        await syncStockFromOneC();
        await rebalanceReadyToShip([...oneCProductIds]);

        const remainders = await prisma.orderItem.findMany({
          where: { id: { in: remainderItemIds }, status: "AWAITING_SUPPLY" },
          include: { offer: { select: { supplierId: true, price: true, quotedPrice: true, currency: true, exchangeRate: true } } },
        });
        for (const r of remainders) {
          const existing = await prisma.supplierOrderLine.findFirst({
            where: { orderItemId: r.id, status: { not: "DELIVERED" } },
            select: { id: true },
          });
          if (existing || !r.offer?.supplierId) continue;
          const purchase = await prisma.supplierPurchase.create({
            data: { supplierId: r.offer.supplierId, orderId },
          });
          await prisma.supplierOrderLine.create({
            data: {
              productId: r.productId,
              supplierId: r.offer.supplierId,
              offerId: r.offerId,
              price: r.offer.price,
              quotedPrice: r.offer.quotedPrice ?? r.offer.price,
              currency: r.offer.currency ?? "RUB",
              exchangeRate: r.offer.exchangeRate ?? 1,
              quantity: r.quantity,
              orderItemId: r.id,
              purchaseId: purchase.id,
            },
          });
        }
      } catch (error) {
        console.error("[realization] post-sync failed", error);
      }
    }

    revalidate();
    return { ok: true, message: `Отгружено позиций: ${shippedItemIds.length}. Реализация 1С № ${realization.number} привязана.` };
  } catch (error) {
    console.error("[process-realization]", error);
    return { ok: false, error: error instanceof Error ? error.message : "Не удалось обработать реализацию" };
  }
}

async function generateUpdFromRealization(
  order: { id: string; orderNumber: string; deliveryNote: string | null; invoiceNumber: string | null; invoiceDate: Date | null; handover: string | null; handoverNote: string | null; bankTransactions: { documentNumber: string | null; date: Date }[] },
  company: { name: string; address: string | null; inn: string | null; kpp: string | null; hasContract: boolean; contract: string | null },
  realization: { ref: string; number: string; date: Date; lines: { itemRef: string; quantity: number; price: number; sum: number; vatRate: string; vatSum: number; countryCode?: string; countryName?: string; gtdNumber?: string }[] },
  items: { id: string; productId: string; nameSnapshot: string; quantity: number; priceSnapshot: number; bonus: number; product: { id: string; sku: string; name: string } }[],
  quantities: Record<string, number>
) {
  const ruDate = (d: Date) => d.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });

  // Prefer the issued Счет-фактура number; fall back to the realization number
  // if the Счет-фактура entity is not published in OData.
  let updNumber = realization.number;
  try {
    updNumber = await getOneCRealizationInvoiceNumber(realization.ref);
  } catch (error) {
    console.error("[realization] invoice number lookup failed, using realization number", error);
  }

  // Map realization lines to site products for names/SKU.
  const links = await prisma.oneCProductLink.findMany({
    where: { ref: { in: realization.lines.map((l) => l.itemRef) } },
    include: { product: { select: { id: true, sku: true, name: true } } },
  });
  const productByRef = new Map(links.map((l) => [l.ref, l.product]));
  const refByProduct = new Map(links.map((l) => [l.product.id, l.ref]));

  const lines = realization.lines
    .map((l, i) => {
      const product = productByRef.get(l.itemRef);
      const siteItem = product ? items.find((item) => item.productId === product.id) : undefined;
      const qty = siteItem ? Math.min(l.quantity, Number(quantities[siteItem.id] ?? siteItem.quantity)) : l.quantity;
      if (qty <= 0) return null;
      return {
        sku: product?.sku ?? siteItem?.product.sku ?? `1C-${i + 1}`,
        name: product?.name ?? siteItem?.nameSnapshot ?? `Товар ${i + 1}`,
        quantity: qty,
        price: Math.round(l.price * 100),
        vat: Math.round((l.vatSum / l.quantity) * qty * 100),
        countryCode: l.countryCode,
        countryName: l.countryName,
        gtdNumber: l.gtdNumber,
      };
    })
    .filter(Boolean) as { sku: string; name: string; quantity: number; price: number; vat: number; countryCode?: string; countryName?: string; gtdNumber?: string }[];

  const percent = vatPercent(realization.lines[0]?.vatRate ?? "НДС22");
  const terminal = order.deliveryNote?.match(/Терминал: ([^\n]+)/)?.[1]?.trim();
  const address = company.address ?? "";
  const delivery = terminal ? `терминал ТК: ${terminal}` : noteAddress(order.deliveryNote);
  const contractNumber = company.hasContract && company.contract ? company.contract.replace(/^№\s*/, "").trim() : null;

  const pdf = await renderUpdPdf({
    number: updNumber,
    dateText: dateText(realization.date),
    date: ruDate(realization.date),
    shipmentNumber: realization.number,
    buyer: { name: company.name, address, inn: company.inn ?? "", kpp: company.kpp ?? "" },
    consignee: [company.name, delivery || address].filter(Boolean).join(", "),
    payments: order.bankTransactions.map((t) => `${t.documentNumber ?? "б/н"} от ${ruDate(t.date)}`).join(", "),
    basis: contractNumber
      ? `Договор № ${contractNumber}`
      : order.invoiceNumber
        ? `Счет на оплату № ${order.invoiceNumber}${order.invoiceDate ? ` от ${ruDate(order.invoiceDate)}` : ""}`
        : `Заказ № ${order.orderNumber}`,
    transport: order.handover === "Передан в ТК" ? (order.handoverNote ?? "") : "",
    vatRate: percent,
    lines,
  });

  const fileName = `УПД № ${updNumber} от ${ruDate(realization.date)}.pdf`;
  const fileUrl = await uploadOrderDocumentFile(order.id, "UPD", pdf, fileName);
  await prisma.orderDocument.create({ data: { orderId: order.id, category: "UPD", fileName, fileUrl } });
}
