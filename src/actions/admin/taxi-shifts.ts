"use server";

import { revalidatePath } from "next/cache";
import { TaxiShiftStatus, TaxiShiftType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessDenied, getMyAccess } from "@/lib/access-server";
import { fleetWriteRequest } from "@/lib/yandex-fleet";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

function dateAt(date: string, time: string) {
  const value = new Date(`${date}T${time}:00+03:00`);
  return Number.isNaN(value.getTime()) ? null : value;
}

export async function getTaxiShiftData() {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const me = await getMyAccess();
  const [shifts, drivers, vehicles, repairs, settings] = await Promise.all([
    prisma.taxiShift.findMany({
      where: me?.role === "DRIVER" ? { driverId: me.userId } : undefined,
      include: {
        driver: { select: { id: true, lastName: true, firstName: true, patronymic: true, login: true } },
        vehicle: { select: { id: true, brand: true, model: true, licensePlate: true, status: true } },
      },
      orderBy: [{ date: "asc" }, { startAt: "asc" }],
    }),
    prisma.user.findMany({
      where: me?.role === "DRIVER" ? { id: me.userId, role: "DRIVER" } : { role: "DRIVER" },
      select: { id: true, lastName: true, firstName: true, patronymic: true, login: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.vehicle.findMany({
      where: me?.role === "DRIVER" ? { taxiShifts: { some: { driverId: me.userId } } } : undefined,
      select: { id: true, brand: true, model: true, licensePlate: true, status: true },
      orderBy: [{ brand: "asc" }, { model: "asc" }],
    }),
    prisma.repair.findMany({
      where: { status: { in: ["PLANNED", "IN_REPAIR", "AWAITING_PARTS"] } },
      select: { vehicleId: true, date: true, status: true },
    }),
    prisma.taxiShiftSettings.findUnique({ where: { id: 1 } }),
  ]);
  return {
    ok: true,
    shifts,
    drivers,
    vehicles,
    repairs,
    settings: settings ?? {
      id: 1,
      firstFrom: "10:00",
      firstTo: "22:00",
      secondFrom: "22:00",
      secondTo: "10:00",
    },
  } as const;
}

export async function saveTaxiShiftSettings(input: {
  firstFrom: string;
  firstTo: string;
  secondFrom: string;
  secondTo: string;
}): Promise<ActionResult> {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(input.firstFrom) || !time.test(input.firstTo) || !time.test(input.secondFrom) || !time.test(input.secondTo)) {
    return { ok: false, error: "Некорректное время смены" };
  }
  await prisma.taxiShiftSettings.upsert({
    where: { id: 1 },
    create: { id: 1, ...input },
    update: input,
  });
  revalidatePath("/admin/taxi-fleet/schedule");
  return { ok: true };
}

export async function saveTaxiShift(input: {
  id?: string;
  date: string;
  type: TaxiShiftType;
  status: TaxiShiftStatus;
  vehicleId: string;
  driverId: string;
  comment?: string;
}): Promise<ActionResult> {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const me = await getMyAccess();
  if (me?.role === "DRIVER" && input.driverId !== me.userId) {
    return { ok: false, error: "Водитель может назначать только себя" };
  }
  const date = new Date(`${input.date}T12:00:00+03:00`);
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Укажите дату смены" };

  const settings = await prisma.taxiShiftSettings.findUnique({ where: { id: 1 } });
  const firstFrom = settings?.firstFrom ?? "10:00";
  const firstTo = settings?.firstTo ?? "22:00";
  const secondFrom = settings?.secondFrom ?? "22:00";
  const secondTo = settings?.secondTo ?? "10:00";

  let startAt: Date | null;
  let endAt: Date | null;
  if (input.type === "FIRST") {
    startAt = dateAt(input.date, firstFrom);
    endAt = dateAt(input.date, firstTo);
  } else if (input.type === "SECOND") {
    startAt = dateAt(input.date, secondFrom);
    const endDate = new Date(date);
    endDate.setDate(endDate.getDate() + 1);
    endAt = dateAt(endDate.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" }), secondTo);
  } else {
    startAt = dateAt(input.date, "10:00");
    const endDate = new Date(date);
    endDate.setDate(endDate.getDate() + 1);
    endAt = dateAt(endDate.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" }), "10:00");
  }
  if (!startAt || !endAt) return { ok: false, error: "Некорректное время смены" };

  const repairs = await prisma.repair.findMany({
    where: {
      vehicleId: input.vehicleId,
      status: { in: ["PLANNED", "IN_REPAIR", "AWAITING_PARTS"] },
      date: { gte: startAt, lte: endAt },
    },
    select: { id: true },
  });
  if (repairs.length) return { ok: false, error: "Машина запланирована или находится в ремонте" };

  const driver = await prisma.user.findUnique({ where: { id: input.driverId }, select: { role: true } });
  if (!driver || driver.role !== "DRIVER") return { ok: false, error: "Выберите водителя" };
  const vehicle = await prisma.vehicle.findUnique({ where: { id: input.vehicleId }, select: { id: true } });
  if (!vehicle) return { ok: false, error: "Выберите ТС" };

  const data = {
    date,
    type: input.type,
    status: input.status,
    vehicleId: input.vehicleId,
    driverId: input.driverId,
    startAt,
    endAt,
    comment: input.comment?.trim() || null,
  };
  const saved = input.id
    ? await prisma.taxiShift.update({ where: { id: input.id }, data })
    : await prisma.taxiShift.create({ data });
  revalidatePath("/admin/taxi-fleet/schedule");
  revalidatePath("/admin/taxi-fleet/logistics");
  return { ok: true, id: saved.id };
}

export async function applyTaxiShiftToFleet(id: string): Promise<ActionResult & { message?: string }> {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const me = await getMyAccess();
  const shift = await prisma.taxiShift.findUnique({
    where: { id },
    include: {
      driver: { select: { id: true, fleetDriverId: true } },
      vehicle: { select: { id: true, fleetCarId: true } },
    },
  });
  if (!shift) return { ok: false, error: "Смена не найдена" };
  if (me?.role === "DRIVER" && shift.driverId !== me.userId) {
    return { ok: false, error: "Можно применять только свою смену" };
  }
  if (!shift.driver.fleetDriverId) return { ok: false, error: "У водителя не найден fleet_driver_id. Сначала сопоставьте карточку Яндекс.Флот" };
  if (!shift.vehicle.fleetCarId) return { ok: false, error: "У ТС не найден fleet_car_id. Откройте Техника и дождитесь сверки с Яндекс.Флот" };

  const result = await fleetWriteRequest("PUT", "/v1/parks/driver-profiles/car-bindings", {
    car_id: shift.vehicle.fleetCarId,
    driver_profile_id: shift.driver.fleetDriverId,
  });
  if (!result.ok) return result;
  await prisma.taxiShift.update({ where: { id }, data: { status: "WORKED" } });
  revalidatePath("/admin/taxi-fleet/schedule");
  revalidatePath("/admin/taxi-fleet/dispatch");
  return { ok: true, message: "Закрепление отправлено в Яндекс.Флот" };
}

export async function unbindTaxiShiftFromFleet(id: string): Promise<ActionResult & { message?: string }> {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const me = await getMyAccess();
  const shift = await prisma.taxiShift.findUnique({
    where: { id },
    include: {
      driver: { select: { fleetDriverId: true } },
      vehicle: { select: { fleetCarId: true } },
    },
  });
  if (!shift) return { ok: false, error: "Смена не найдена" };
  if (me?.role === "DRIVER" && shift.driverId !== me.userId) {
    return { ok: false, error: "Можно изменять только свою смену" };
  }
  if (!shift.driver.fleetDriverId || !shift.vehicle.fleetCarId) {
    return { ok: false, error: "Нет идентификаторов Яндекс.Флот для отвязки" };
  }
  const result = await fleetWriteRequest("DELETE", "/v1/parks/driver-profiles/car-bindings", {
    car_id: shift.vehicle.fleetCarId,
    driver_profile_id: shift.driver.fleetDriverId,
  });
  if (!result.ok) return result;
  await prisma.taxiShift.update({ where: { id }, data: { status: "CANCELLED" } });
  revalidatePath("/admin/taxi-fleet/schedule");
  revalidatePath("/admin/taxi-fleet/dispatch");
  return { ok: true, message: "Закрепление отвязано в Яндекс.Флот" };
}

export async function deleteTaxiShift(id: string): Promise<ActionResult> {
  const denied = await accessDenied("taxi.schedule");
  if (denied) return denied;
  const me = await getMyAccess();
  const shift = await prisma.taxiShift.findUnique({ where: { id }, select: { driverId: true } });
  if (!shift) return { ok: false, error: "Смена не найдена" };
  if (me?.role === "DRIVER" && shift.driverId !== me.userId) return { ok: false, error: "Можно удалять только свою смену" };
  await prisma.taxiShift.delete({ where: { id } });
  revalidatePath("/admin/taxi-fleet/schedule");
  return { ok: true };
}
