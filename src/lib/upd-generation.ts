import "server-only";
import { prisma } from "@/lib/prisma";
import { vatPercent } from "@/lib/onec-invoice";
import { getOneCRealizationInvoiceNumber } from "@/lib/onec-realization";
import { uploadOrderDocumentFile } from "@/lib/order-document-storage";
import { renderUpdPdf } from "@/lib/upd-pdf";
import { dateText, noteAddress } from "@/lib/order-invoice";

export async function generateUpdFromRealization(
  order: { id: string; orderNumber: string; deliveryNote: string | null; invoiceNumber: string | null; invoiceDate: Date | null; handover: string | null; handoverNote: string | null; bankTransactions: { documentNumber: string | null; date: Date }[] },
  company: { name: string; address: string | null; inn: string | null; kpp: string | null; hasContract: boolean; contract: string | null },
  realization: { ref: string; number: string; date: Date; lines: { itemRef: string; quantity: number; price: number; sum: number; vatRate: string; vatSum: number; countryCode?: string; countryName?: string; gtdNumber?: string }[] },
  items: { id: string; productId: string; nameSnapshot: string; quantity: number; priceSnapshot: number; bonus: number; product: { id: string; sku: string; name: string } }[],
  quantities: Record<string, number>
) {
  const ruDate = (d: Date) => d.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });

  let updNumber = realization.number;
  try {
    updNumber = await getOneCRealizationInvoiceNumber(realization.ref);
  } catch (error) {
    console.error("[realization] invoice number lookup failed, using realization number", error);
  }

  const links = await prisma.oneCProductLink.findMany({
    where: { ref: { in: realization.lines.map((l) => l.itemRef) } },
    include: { product: { select: { id: true, sku: true, name: true } } },
  });
  const productByRef = new Map(links.map((l) => [l.ref, l.product]));

  console.log("[upd-generation] realization lines", JSON.stringify(realization.lines, null, 2));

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

  console.log("[upd-generation] pdf lines", JSON.stringify(lines, null, 2));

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
