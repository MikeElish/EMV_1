"use server";

import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { revalidatePath } from "next/cache";
import { FleetFineType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessDenied } from "@/lib/access-server";
import { recalculateTaxiOrderDeductions } from "@/actions/admin/taxi-logistics";
import { getMyAccess } from "@/lib/access-server";

export type ActionResult = { ok: true } | { ok: false; error: string };
const MAX_FILE_SIZE = 20 * 1024 * 1024;

export async function createFleetFine(formData: FormData): Promise<ActionResult> {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  const me = await getMyAccess();

  const type = String(formData.get("type") ?? "") as FleetFineType;
  const number = String(formData.get("number") ?? "").trim();
  const dateValue = String(formData.get("date") ?? "");
  const date = new Date(dateValue);
  const amount = Number(String(formData.get("amount") ?? "").replace(",", ".").replace(/\s/g, ""));
  const note = String(formData.get("note") ?? "").trim();
  const file = formData.get("file");

  if (!Object.values(FleetFineType).includes(type)) return { ok: false, error: "Выберите тип штрафа" };
  if (!number) return { ok: false, error: "Укажите номер штрафа" };
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Укажите дату" };
  if (!(amount > 0)) return { ok: false, error: "Укажите сумму штрафа" };

  let fileName: string | null = null;
  let fileUrl: string | null = null;
  const driverId: string | null = me?.role === "DRIVER" ? me.userId : String(formData.get("driverId") ?? "").trim() || null;
  if (driverId) {
    const driver = await prisma.user.findUnique({ where: { id: driverId }, select: { id: true, role: true } });
    if (!driver || driver.role !== "DRIVER") return { ok: false, error: "Выберите водителя" };
  }
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FILE_SIZE) return { ok: false, error: "Файл больше 20 МБ" };
    const dir = path.join(process.cwd(), "public", "uploads", "fleet-fines");
    await mkdir(dir, { recursive: true });
    const stored = `${Date.now()}-${crypto.randomUUID()}${path.extname(file.name)}`;
    await writeFile(path.join(dir, stored), Buffer.from(await file.arrayBuffer()));
    fileName = file.name;
    fileUrl = `/uploads/fleet-fines/${stored}`;
  }

  await prisma.fleetFine.create({
    data: {
      type,
      number,
      date,
      amount: Math.round(amount * 100),
      driverId,
      note: note || null,
      fileName,
      fileUrl,
    },
  });
  await recalculateTaxiOrderDeductions(date);
  revalidatePath("/admin/taxi-fleet/fines");
  revalidatePath("/admin/taxi-fleet/logistics");
  return { ok: true };
}

export async function deleteFleetFine(id: string): Promise<ActionResult> {
  const denied = await accessDenied("taxi.logistics");
  if (denied) return denied;
  const me = await getMyAccess();
  const fine = await prisma.fleetFine.findUnique({ where: { id }, select: { date: true, driverId: true } });
  if (!fine) return { ok: false, error: "Штраф не найден" };
  if (me?.role === "DRIVER" && fine.driverId !== me.userId) return { ok: false, error: "Можно удалять только свой штраф" };
  await prisma.fleetFine.deleteMany({ where: { id } });
  if (fine) await recalculateTaxiOrderDeductions(fine.date);
  revalidatePath("/admin/taxi-fleet/fines");
  revalidatePath("/admin/taxi-fleet/logistics");
  return { ok: true };
}
