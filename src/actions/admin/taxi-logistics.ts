"use server";

import { revalidatePath } from "next/cache";
import { TaxiOrderType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessDenied, getMyAccess } from "@/lib/access-server";
import { syncYandexFleetOrders } from "@/lib/yandex-fleet-orders";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

function moscowDate(value: string) {
  if (!value) return null;
  const date = value.includes("T")
    ? new Date(`${value}:00+03:00`)
    : new Date(`${value}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function rub(value: FormDataEntryValue | null) {
  const n = Number(String(value ?? "0").replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

function moscowDayBounds(date: Date) {
  const iso = date.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
  return {
    start: new Date(`${iso}T00:00:00+03:00`),
    end: new Date(`${iso}T23:59:59.999+03:00`),
  };
}

export async function markTaxiShiftStatuses() {
  const planned = await prisma.taxiShift.findMany({
    where: { status: "PLANNED" },
    select: { id: true, driverId: true, startAt: true, endAt: true },
  });
  for (const shift of planned) {
    const hasOrder = await prisma.taxiOrder.findFirst({
      where: {
        OR: [
          { shiftId: shift.id },
          {
            driverId: shift.driverId,
            date: { gte: shift.startAt, lte: shift.endAt },
          },
        ],
      },
      select: { id: true },
    });
    if (hasOrder) {
      await prisma.taxiShift.update({
        where: { id: shift.id },
        data: { status: "WORKED" },
      });
    }
  }
  revalidatePath("/admin/taxi-fleet/schedule");
}

export async function recalculateTaxiOrderDeductions(date?: Date) {
  const boundsDates = date ? [date] : await prisma.taxiOrder.findMany({
    distinct: ["date"],
    select: { date: true },
  }).then((rows) => rows.map((row) => row.date));

  const calculation = await prisma.taxiCalculationSettings.findUnique({ where: { id: 1 } });
  const fuelRetention = calculation?.fuelRetentionPercent ?? 50;
  const taxiServicePercent = calculation?.taxiServicePercent ?? 20;
  const cargoServicePercent = calculation?.cargoServicePercent ?? 20.03;
  const serviceVatPercent = calculation?.serviceVatPercent ?? 4.4;
  const taxiParkOrderPercent = calculation?.taxiParkOrderPercent ?? 50;
  const cargoParkOrderPercent = calculation?.cargoParkOrderPercent ?? 50;

  for (const current of boundsDates) {
    const { start, end } = moscowDayBounds(current);
    const [orders, fuel, fines, repairs] = await Promise.all([
      prisma.taxiOrder.findMany({ where: { date: { gte: start, lte: end } } }),
      prisma.fuelReceipt.findMany({ where: { date: { gte: start, lte: end } }, select: { totalAmount: true } }),
      prisma.fleetFine.findMany({ where: { date: { gte: start, lte: end } }, select: { amount: true } }),
      prisma.repair.findMany({
        where: { date: { gte: start, lte: end } },
        include: { lines: { select: { quantity: true, price: true } } },
      }),
    ]);
    if (!orders.length) continue;
    const totalBase = orders.reduce((sum, order) => sum + order.orderAmount + order.tipAmount, 0);
    const fuelTotal = Math.round(fuel.reduce((sum, row) => sum + row.totalAmount, 0) * fuelRetention / 100);
    const fineTotal = fines.reduce((sum, row) => sum + row.amount, 0);
    const repairTotal = repairs.reduce(
      (sum, repair) => sum + repair.lines.reduce((lineSum, line) => lineSum + Math.round(line.quantity * line.price), 0),
      0
    );

    let allocatedFuel = 0;
    let allocatedFine = 0;
    let allocatedRepair = 0;
    for (let index = 0; index < orders.length; index++) {
      const order = orders[index];
      const base = order.orderAmount + order.tipAmount;
      const share = totalBase > 0 ? base / totalBase : 1 / orders.length;
      const isLast = index === orders.length - 1;
      const fuelDeduction = isLast ? fuelTotal - allocatedFuel : Math.round(fuelTotal * share);
      const fineDeduction = isLast ? fineTotal - allocatedFine : Math.round(fineTotal * share);
      const repairDeduction = isLast ? repairTotal - allocatedRepair : Math.round(repairTotal * share);
      const servicePercent = order.type === "CARGO" ||
        order.tariffCategory?.toLowerCase().includes("груз") ||
        order.tariffCategory?.toLowerCase().includes("cargo")
        ? cargoServicePercent
        : order.type === "TAXI"
          ? taxiServicePercent
          : cargoServicePercent;
      const serviceCommission = order.type === "INTERNAL" ? 0 : Math.round(order.orderAmount * servicePercent / 100);
      const serviceVat = order.type === "INTERNAL" ? 0 : Math.round(order.orderAmount * serviceVatPercent / 100);
      const parkOrderPercent = servicePercent === cargoServicePercent
        ? cargoParkOrderPercent
        : taxiParkOrderPercent;
      const parkCommission = order.type === "INTERNAL" ? 0 : Math.round(order.orderAmount * parkOrderPercent / 100);
      allocatedFuel += fuelDeduction;
      allocatedFine += fineDeduction;
      allocatedRepair += repairDeduction;
      await prisma.taxiOrder.update({
        where: { id: order.id },
        data: { fuelDeduction, fineDeduction, repairDeduction, serviceCommission, serviceVat, parkCommission },
      });
    }
  }
  await markTaxiShiftStatuses();
}

export async function saveTaxiOrder(formData: FormData): Promise<ActionResult> {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  const me = await getMyAccess();

  const id = String(formData.get("id") ?? "").trim();
  const type = String(formData.get("type") ?? "") as TaxiOrderType;
  const date = moscowDate(String(formData.get("date") ?? ""));
  const driverName = String(formData.get("driverName") ?? "").trim();
  const driverId = String(formData.get("driverId") ?? "").trim() || null;
  if (!date) return { ok: false, error: "Укажите дату" };
  if (!Object.values(TaxiOrderType).includes(type)) return { ok: false, error: "Выберите тип заказа" };
  if (driverName.length < 2) return { ok: false, error: "Укажите ФИО водителя" };
  if (!driverId) return { ok: false, error: "Выберите водителя из карточки сотрудников" };
  if (me?.role === "DRIVER" && driverId !== me.userId) return { ok: false, error: "Можно создавать только свои заказы" };
  const driver = await prisma.user.findUnique({ where: { id: driverId }, select: { id: true, role: true } });
  if (!driver || driver.role !== "DRIVER") return { ok: false, error: "Выбран сотрудник не является водителем" };

  const prefix = type === "CARGO" ? "G" : type === "TAXI" ? "T" : type === "INTERNAL" ? "V" : "Y";
  let number = String(formData.get("number") ?? "").trim();
  if (!number) {
    const count = await prisma.taxiOrder.count({ where: { type } });
    number = `${prefix}-${String(count + 1).padStart(6, "0")}`;
  }

  const orderAmount = rub(formData.get("orderAmount"));
  const tipAmount = rub(formData.get("tipAmount"));
  const cashAmount = rub(formData.get("cashAmount"));
  const cashlessAmount = rub(formData.get("cashlessAmount"));
  const serviceCommission = rub(formData.get("serviceCommission"));
  const serviceVat = rub(formData.get("serviceVat"));
  const parkCommission = type === "INTERNAL" ? 0 : rub(formData.get("parkCommission"));
  const taxRetention = rub(formData.get("taxRetention"));
  const day = moscowDayBounds(date);
  const shift = await prisma.taxiShift.findFirst({
    where: { driverId, date: { gte: day.start, lte: day.end } },
    select: { id: true },
  });

  const data = {
    number,
    type,
    date,
    driverId,
    driverName,
    originAddress: String(formData.get("originAddress") ?? "").trim() || null,
    destinationAddress: type === "CARGO" || type === "TAXI" ? String(formData.get("destinationAddress") ?? "").trim() || null : null,
    customerPhone: String(formData.get("customerPhone") ?? "").trim() || null,
    cargoDescription: type === "CARGO" ? String(formData.get("cargoDescription") ?? "").trim() || null : null,
    fleetOrderId: type === "YANDEX" ? String(formData.get("fleetOrderId") ?? "").trim() || null : null,
    fleetOrderUrl: type === "YANDEX" ? String(formData.get("fleetOrderUrl") ?? "").trim() || null : null,
    mapUrl: String(formData.get("mapUrl") ?? "").trim() || null,
    workStartedAt: moscowDate(String(formData.get("workStartedAt") ?? "")),
    workFinishedAt: moscowDate(String(formData.get("workFinishedAt") ?? "")),
    orderAmount,
    tipAmount,
    cashAmount,
    cashlessAmount,
    serviceCommission: type === "TAXI" || type === "CARGO" || type === "INTERNAL" ? 0 : serviceCommission,
    serviceVat: type === "TAXI" || type === "CARGO" || type === "INTERNAL" ? 0 : serviceVat,
    parkCommission,
    taxRetention,
    comment: String(formData.get("comment") ?? "").trim() || null,
    shiftId: shift?.id ?? null,
  };

  if (id && me?.role === "DRIVER") {
    const existing = await prisma.taxiOrder.findUnique({ where: { id }, select: { driverId: true } });
    if (!existing || existing.driverId !== me.userId) return { ok: false, error: "Можно изменять только свои заказы" };
  }
  const saved = id
    ? await prisma.taxiOrder.update({ where: { id }, data })
    : await prisma.taxiOrder.create({ data });
  if (shift) await prisma.taxiShift.update({ where: { id: shift.id }, data: { status: "WORKED" } });
  await recalculateTaxiOrderDeductions(date);
  revalidatePath("/admin/taxi-fleet/logistics");
  return { ok: true, id: saved.id };
}

export async function getTaxiLogistics() {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  const me = await getMyAccess();
  if (me?.role !== "DRIVER") {
    try {
      await syncYandexFleetOrders();
      await recalculateTaxiOrderDeductions();
    } catch (error) {
      console.error("[taxi logistics] fleet sync failed:", error);
    }
  }
  const [orders, calculationSettings, drivers] = await Promise.all([
    prisma.taxiOrder.findMany({
      where: me?.role === "DRIVER" ? { driverId: me.userId } : undefined,
      include: { shift: { select: { type: true } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prisma.taxiCalculationSettings.findUnique({
      where: { id: 1 },
      select: { fuelRetentionPercent: true },
    }),
    prisma.user.findMany({
      where: { role: "DRIVER" },
      select: { id: true, lastName: true, firstName: true, patronymic: true, login: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
  ]);
  return { ok: true, orders, settings: calculationSettings, drivers } as const;
}

export async function syncTaxiFleetOrders(): Promise<ActionResult & { imported?: number; updated?: number }> {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  try {
    const result = await syncYandexFleetOrders();
    await recalculateTaxiOrderDeductions();
    revalidatePath("/admin/taxi-fleet/logistics");
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Не удалось синхронизировать Яндекс.Флот" };
  }
}

export async function saveTaxiOrderCommissions(
  id: string,
  commissions: { serviceCommission: number; serviceVat: number; parkCommission: number; taxRetention: number }
): Promise<ActionResult> {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  const me = await getMyAccess();
  const existing = await prisma.taxiOrder.findUnique({ where: { id }, select: { driverId: true } });
  if (!existing) return { ok: false, error: "Заказ не найден" };
  if (me?.role === "DRIVER" && existing.driverId !== me.userId) return { ok: false, error: "Можно изменять только свои заказы" };
  const values = [
    commissions.serviceCommission,
    commissions.serviceVat,
    commissions.parkCommission,
    commissions.taxRetention,
  ];
  if (values.some((value) => !Number.isInteger(value) || value < 0)) {
    return { ok: false, error: "Комиссии должны быть неотрицательными суммами в копейках" };
  }
  await prisma.taxiOrder.update({
    where: { id },
    data: {
      serviceCommission: commissions.serviceCommission,
      serviceVat: commissions.serviceVat,
      parkCommission: commissions.parkCommission,
      taxRetention: commissions.taxRetention,
    },
  });
  await recalculateTaxiOrderDeductions();
  revalidatePath("/admin/taxi-fleet/logistics");
  revalidatePath("/admin/finance/payroll");
  return { ok: true };
}
