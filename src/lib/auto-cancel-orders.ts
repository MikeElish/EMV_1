import "server-only";
import { prisma } from "@/lib/prisma";
import { setLineStatuses } from "@/lib/order-status";

const STALE_DAYS = 30;

export async function cancelStaleOrders(): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - STALE_DAYS);
  cutoff.setHours(0, 0, 0, 0);

  const staleOrders = await prisma.order.findMany({
    where: {
      createdAt: { lt: cutoff },
      shippedAt: null,
      paid: false,
      status: { notIn: ["CANCELLED", "DONE"] },
      items: { none: { paid: true } },
    },
    select: { id: true, items: { where: { status: { not: "CANCELLED" } }, select: { id: true } } },
  });

  let cancelled = 0;
  for (const order of staleOrders) {
    if (!order.items.length) {
      // No active lines left: just mark the order cancelled.
      await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      cancelled++;
      continue;
    }
    await setLineStatuses(
      order.id,
      order.items.map((i) => ({ itemId: i.id, status: "CANCELLED" })),
      { notify: true }
    );
    cancelled++;
  }
  return cancelled;
}
