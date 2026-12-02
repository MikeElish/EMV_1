"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { sendUserInvitation } from "@/lib/user-invitations";
import { getOwnCompanyId } from "@/lib/own-company";
import { generateLogin, generatePasswordHash } from "@/lib/users";
import { accessDenied } from "@/lib/access-server";
import { employeeSchema, type EmployeeInput } from "@/lib/validators/crm";

export type ActionResult = { ok: true } | { ok: false; error: string };

export async function createEmployee(input: EmployeeInput): Promise<ActionResult> {
  const denied = await accessDenied("employees.staff");
  if (denied) return denied;

  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }
  const data = parsed.data;

  const email = data.email?.trim().toLowerCase();
  if (email && (await prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
    return { ok: false, error: "Пользователь с таким email уже существует" };
  }

  let createdId: string | null = null;
  let login = "";
  try {
    const companyId = await getOwnCompanyId();
    login = await generateLogin(data.role, email);
    const passwordHash = await generatePasswordHash();

    createdId = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          lastName: data.lastName || null,
          firstName: data.firstName || null,
          patronymic: data.patronymic || null,
          email: email || null,
          phone: data.phone || null,
          role: data.role,
          companyId,
          position: data.position || null,
          login,
          passwordHash,
        },
        select: { id: true },
      });

      await tx.employee.create({
        data: {
          userId: user.id,
          employeeNumber: data.employeeNumber || null,
          lastName: data.lastName || null,
          firstName: data.firstName || null,
          patronymic: data.patronymic || null,
          birthDate: data.birthDate ?? null,
          position: data.position || null,
          employmentType: data.employmentType,
          contractNumber: data.contractNumber || null,
          startDate: data.startDate ?? null,
          endDate: data.endDate ?? null,
        },
      });

      return user.id;
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  if (email && createdId) {
    try {
      await sendUserInvitation({
        id: createdId,
        login,
        email,
        firstName: data.firstName || null,
        lastName: data.lastName || null,
      });
    } catch (error) {
      console.error("[employee-invitation] could not send invitation", error);
      return {
        ok: false,
        error: "Сотрудник создан, но письмо с приглашением не отправлено. Проверьте настройки почты и отправьте приглашение из карточки пользователя.",
      };
    }
  }

  revalidatePath("/admin/employees");
  revalidatePath("/admin/crm/users");
  return { ok: true };
}

export async function updateEmployee(id: string, input: EmployeeInput): Promise<ActionResult> {
  const denied = await accessDenied("employees.staff");
  if (denied) return denied;

  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }
  const data = parsed.data;

  const existing = await prisma.employee.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, role: true } } },
  });
  if (!existing) return { ok: false, error: "Сотрудник не найден" };

  const email = data.email?.trim().toLowerCase();
  if (email && email !== existing.user.email) {
    const duplicate = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (duplicate) return { ok: false, error: "Пользователь с таким email уже существует" };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.user.id },
        data: {
          lastName: data.lastName || null,
          firstName: data.firstName || null,
          patronymic: data.patronymic || null,
          email: email || null,
          phone: data.phone || null,
          role: data.role,
          position: data.position || null,
        },
      });

      await tx.employee.update({
        where: { id },
        data: {
          employeeNumber: data.employeeNumber || null,
          lastName: data.lastName || null,
          firstName: data.firstName || null,
          patronymic: data.patronymic || null,
          birthDate: data.birthDate ?? null,
          position: data.position || null,
          employmentType: data.employmentType,
          contractNumber: data.contractNumber || null,
          startDate: data.startDate ?? null,
          endDate: data.endDate ?? null,
        },
      });
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  revalidatePath("/admin/employees");
  revalidatePath("/admin/crm/users");
  return { ok: true };
}

export async function deleteEmployee(id: string): Promise<ActionResult> {
  const denied = await accessDenied("employees.staff");
  if (denied) return denied;

  const existing = await prisma.employee.findUnique({ where: { id }, select: { userId: true } });
  if (!existing) return { ok: true };

  await prisma.user.delete({ where: { id: existing.userId } });

  revalidatePath("/admin/employees");
  revalidatePath("/admin/crm/users");
  return { ok: true };
}
