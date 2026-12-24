"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { accessDenied } from "@/lib/access-server";
import { recalculateTaxiOrderDeductions } from "@/actions/admin/taxi-logistics";

export type CalculationSettingsInput = {
  fuelRetentionPercent: number;
  taxiServicePercent: number;
  cargoServicePercent: number;
  serviceVatPercent: number;
  taxiParkOrderPercent: number;
  taxiParkProfitPercent: number;
  cargoParkOrderPercent: number;
  cargoParkProfitPercent: number;
  firstShiftFrom: string;
  firstShiftTo: string;
  secondShiftFrom: string;
  secondShiftTo: string;
};

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

export async function saveTaxiCalculationSettings(input: CalculationSettingsInput): Promise<ActionResult> {
  const denied = await accessDenied("taxi.settings");
  if (denied) return denied;
  const values = [
    input.fuelRetentionPercent,
    input.taxiServicePercent,
    input.cargoServicePercent,
    input.serviceVatPercent,
    input.taxiParkOrderPercent,
    input.taxiParkProfitPercent,
    input.cargoParkOrderPercent,
    input.cargoParkProfitPercent,
  ];
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) {
    return { ok: false, error: "Проценты должны быть в пределах от 0 до 100" };
  }
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(input.firstShiftFrom) || !timePattern.test(input.firstShiftTo) || !timePattern.test(input.secondShiftFrom) || !timePattern.test(input.secondShiftTo)) {
    return { ok: false, error: "Некорректное время смены" };
  }
  await prisma.taxiCalculationSettings.upsert({
    where: { id: 1 },
    create: { id: 1, ...input },
    update: input,
  });
  await prisma.taxiShiftSettings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      firstFrom: input.firstShiftFrom,
      firstTo: input.firstShiftTo,
      secondFrom: input.secondShiftFrom,
      secondTo: input.secondShiftTo,
    },
    update: {
      firstFrom: input.firstShiftFrom,
      firstTo: input.firstShiftTo,
      secondFrom: input.secondShiftFrom,
      secondTo: input.secondShiftTo,
    },
  });
  await recalculateTaxiOrderDeductions();
  revalidatePath("/admin/taxi-fleet/settings");
  revalidatePath("/admin/taxi-fleet/logistics");
  revalidatePath("/admin/finance/payroll");
  return { ok: true, message: "Условия расчёта сохранены" };
}
