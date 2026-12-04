import { NextResponse } from "next/server";
import { unlink } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { getOneCRealization } from "@/lib/onec-realization";
import { generateUpdFromRealization } from "@/lib/upd-generation";

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (token !== "regen-upd-251126") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const order = await prisma.order.findFirst({
    where: { orderNumber: "251126/1" },
    include: {
      user: { select: { company: true } },
      buyerCompany: true,
      bankTransactions: { where: { incoming: true }, select: { documentNumber: true, date: true } },
      items: {
        where: { status: "READY_TO_SHIP" },
        include: { product: { select: { id: true, sku: true, name: true, stock: true } } },
      },
    },
  });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const saleRef = order.items.find((i) => i.saleRef)?.saleRef;
  if (!saleRef) return NextResponse.json({ error: "No saleRef" }, { status: 400 });

  const company = order.buyerCompany ?? order.user?.company;
  if (!company) return NextResponse.json({ error: "No buyer company" }, { status: 400 });

  const realization = await getOneCRealization(saleRef);
  if (!realization) return NextResponse.json({ error: "Realization not found" }, { status: 404 });

  const docs = await prisma.orderDocument.findMany({ where: { orderId: order.id, category: "UPD" } });
  for (const doc of docs) {
    try {
      await unlink(path.join(process.cwd(), "public", doc.fileUrl));
    } catch {
      // ignore
    }
    await prisma.orderDocument.delete({ where: { id: doc.id } });
  }

  const quantities: Record<string, number> = {};
  for (const item of order.items) {
    quantities[item.id] = item.quantity;
  }

  await generateUpdFromRealization(order, company, realization, order.items, quantities);

  const newDocs = await prisma.orderDocument.findMany({
    where: { orderId: order.id, category: "UPD" },
    select: { fileName: true, fileUrl: true },
  });

  return NextResponse.json({ ok: true, documents: newDocs });
}
