import { unlink } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { processOrderRealization } from "@/actions/admin/realization";

async function main() {
  const order = await prisma.order.findFirst({
    where: { orderNumber: "251126/1" },
    include: { items: { select: { id: true, status: true, quantity: true, saleRef: true } } },
  });
  if (!order) throw new Error("Order not found");

  // Delete existing UPD documents.
  const docs = await prisma.orderDocument.findMany({
    where: { orderId: order.id, category: "UPD" },
  });
  for (const doc of docs) {
    const filePath = path.join(process.cwd(), "public", doc.fileUrl);
    try {
      await unlink(filePath);
    } catch {
      // ignore
    }
    await prisma.orderDocument.delete({ where: { id: doc.id } });
  }
  console.log("Deleted old UPD documents:", docs.length);

  // Build quantities map for READY_TO_SHIP items.
  const quantities: Record<string, number> = {};
  for (const item of order.items) {
    if (item.status === "READY_TO_SHIP") {
      quantities[item.id] = item.quantity;
    }
  }

  // Find the linked realization ref.
  const saleRef = order.items.find((i) => i.saleRef)?.saleRef;
  if (!saleRef) throw new Error("No saleRef linked to order items");

  const formData = new FormData();
  formData.set("orderId", order.id);
  formData.set("saleRef", saleRef);
  formData.set("quantities", JSON.stringify(quantities));

  const result = await processOrderRealization(formData);
  console.log("Result:", result);

  if (!result.ok) process.exit(1);

  const newDocs = await prisma.orderDocument.findMany({
    where: { orderId: order.id, category: "UPD" },
    select: { fileName: true, fileUrl: true },
  });
  console.log("New UPD documents:", JSON.stringify(newDocs, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
