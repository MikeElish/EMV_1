import { NextResponse } from "next/server";
import { unlink } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { processOrderRealization } from "@/actions/admin/realization";

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (token !== "regen-upd-251126") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const order = await prisma.order.findFirst({
    where: { orderNumber: "251126/1" },
    include: { items: { select: { id: true, status: true, quantity: true, saleRef: true } } },
  });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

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
    if (item.status === "READY_TO_SHIP") quantities[item.id] = item.quantity;
  }
  const saleRef = order.items.find((i) => i.saleRef)?.saleRef;
  if (!saleRef) return NextResponse.json({ error: "No saleRef" }, { status: 400 });

  const formData = new FormData();
  formData.set("orderId", order.id);
  formData.set("saleRef", saleRef);
  formData.set("quantities", JSON.stringify(quantities));

  const result = await processOrderRealization(formData);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 });

  const newDocs = await prisma.orderDocument.findMany({
    where: { orderId: order.id, category: "UPD" },
    select: { fileName: true, fileUrl: true },
  });

  return NextResponse.json({ result, documents: newDocs });
}
