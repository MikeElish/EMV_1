import "server-only";
import { prisma } from "@/lib/prisma";
import { fleetRequest } from "@/lib/yandex-fleet";
import { getParkId } from "@/lib/yandex-fleet";

type FleetOrder = {
  id: string;
  short_id?: number;
  status?: string;
  created_at?: string;
  booked_at?: string;
  ended_at?: string;
  address_from?: { address?: string };
  route_points?: { address?: string }[];
  payment_method?: string;
  driver_profile?: { id?: string; name?: string };
  price?: string;
  category?: string;
};

type FleetOrdersPage = {
  orders?: FleetOrder[];
  cursor?: string;
};

function parseMoney(value: string | undefined) {
  if (!value) return 0;
  const number = Number(String(value).replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

function isoDate(value: string | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function syncYandexFleetOrders(from?: Date, to: Date = new Date()) {
  const parkId = await getParkId();
  if (!parkId) throw new Error("Подключение Яндекс.Флот не настроено");

  const start = from ?? new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const range = {
    from: start.toISOString(),
    to: to.toISOString(),
  };
  let cursor: string | undefined;
  let imported = 0;
  let updated = 0;

  do {
    const body: Record<string, unknown> = {
      query: {
        park: {
          id: parkId,
          order: { ended_at: range },
        },
      },
      limit: 100,
      ...(cursor ? { cursor } : {}),
    };
    const page = await fleetRequest<FleetOrdersPage>("/v1/parks/orders/list", body);
    for (const order of page.orders ?? []) {
      if (order.status !== "complete") continue;
      const existing = await prisma.taxiOrder.findFirst({
        where: { fleetOrderId: order.id },
      }).catch(() => null);

      const profileId = order.driver_profile?.id?.trim() || null;
      let driver = profileId
        ? await prisma.user.findUnique({ where: { fleetDriverId: profileId }, select: { id: true, role: true } })
        : null;
      if (!driver && order.driver_profile?.name) {
        const parts = order.driver_profile.name.trim().split(/\s+/);
        driver = await prisma.user.findFirst({
          where: {
            role: "DRIVER",
            OR: parts.map((part) => ({ firstName: { contains: part, mode: "insensitive" as const } })),
          },
          select: { id: true, role: true },
        });
        if (driver && profileId) {
          await prisma.user.update({ where: { id: driver.id }, data: { fleetDriverId: profileId } });
        }
      }
      const driverId = driver?.role === "DRIVER" ? driver.id : null;
      const driverName = order.driver_profile?.name ?? "Водитель Яндекс.Флот";
      const amount = parseMoney(order.price);
      const cashAmount = order.payment_method === "cash" ? amount : 0;
      const cashlessAmount = order.payment_method === "cash" ? 0 : amount;
      const endedAt = isoDate(order.ended_at);
      const date = endedAt ?? isoDate(order.booked_at) ?? isoDate(order.created_at) ?? new Date();
      const originAddress = order.address_from?.address ?? null;
      const destinationAddress = order.route_points?.length
        ? order.route_points[order.route_points.length - 1]?.address ?? null
        : null;
      const fleetOrderUrl = `https://fleet.yandex.ru/orders/${order.id}?park_id=${encodeURIComponent(parkId)}`;
      const dayStart = new Date(date);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(dayStart);
      dayEnd.setHours(23, 59, 59, 999);
      const shift = driverId
        ? await prisma.taxiShift.findFirst({
            where: { driverId, date: { gte: dayStart, lte: dayEnd } },
            select: { id: true },
          })
        : null;

      const data = {
        number: order.short_id ? `Y-${order.short_id}` : `Y-${order.id}`,
        type: "YANDEX" as const,
        date,
        driverId,
        driverName,
        originAddress,
        destinationAddress,
        tariffCategory: order.category ?? null,
        fleetOrderId: order.id,
        fleetOrderUrl,
        workStartedAt: isoDate(order.booked_at),
        workFinishedAt: endedAt,
        orderAmount: amount,
        tipAmount: 0,
        cashAmount,
        cashlessAmount,
        serviceCommission: 0,
        serviceVat: 0,
        parkCommission: 0,
        taxRetention: 0,
        comment: "Импортировано из Яндекс.Флот",
        shiftId: shift?.id ?? null,
      };

      if (existing) {
        await prisma.taxiOrder.update({ where: { id: existing.id }, data });
        updated++;
      } else {
        await prisma.taxiOrder.create({ data });
        imported++;
      }
      if (shift) await prisma.taxiShift.update({ where: { id: shift.id }, data: { status: "WORKED" } });
    }
    cursor = page.cursor;
  } while (cursor);

  return { imported, updated };
}

const HOUR_MS = 60 * 60 * 1000;
const timerState = globalThis as unknown as { __emvTaxiFleetSyncTimer?: ReturnType<typeof setInterval> };

export function startYandexFleetSyncTimer() {
  if (timerState.__emvTaxiFleetSyncTimer) return;
  const run = () => {
    syncYandexFleetOrders()
      .then((result) => console.log(`[taxi-fleet] synced`, result))
      .catch((error) => console.error("[taxi-fleet] sync failed:", error));
  };
  timerState.__emvTaxiFleetSyncTimer = setInterval(run, HOUR_MS);
  setTimeout(run, 15 * 1000);
}
