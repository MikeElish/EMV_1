import { prisma } from "@/lib/prisma";

async function main() {
  const docs = await prisma.orderDocument.findMany({
    where: { order: { orderNumber: "251126/1" }, category: "UPD" },
    select: { fileName: true, fileUrl: true },
  });
  console.log(JSON.stringify(docs, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
