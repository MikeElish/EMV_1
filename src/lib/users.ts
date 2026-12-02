import "server-only";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";

const LOGIN_PREFIX: Partial<Record<Role, string>> = {
  ADMIN: "adm",
  MANAGER: "m",
  SENIOR_MANAGER: "m",
  CHIEF_MANAGER: "m",
  SUPPLIER: "s",
  MECHANIC: "meh",
  DISPATCHER: "d",
  DRIVER: "v",
  ACCOUNTANT: "buh",
};

export async function generatePasswordHash(): Promise<string> {
  return bcrypt.hash(randomBytes(32).toString("base64url"), 12);
}

/**
 * Generate a unique login for a new user.
 * Owner and Customer log in with their email; every other role gets a
 * role-prefixed sequential code (all three manager tiers share one "m..."
 * sequence). If the role has no prefix, the part of the email before @ is used.
 */
export async function generateLogin(role: Role, email: string | undefined): Promise<string> {
  if (role === "CUSTOMER") {
    if (!email) throw new Error("Для роли «Покупатель» обязателен email — он используется как логин");
    return email;
  }

  const prefix = LOGIN_PREFIX[role];
  if (!prefix) {
    if (!email) throw new Error("Не удалось определить логин для этой роли");
    const local = email.split("@")[0];
    if (!local) throw new Error("Не удалось определить логин для этой роли");
    const base = local.toLowerCase().replace(/[^a-z0-9._-]/g, "");
    if (!base) throw new Error("Не удалось определить логин для этой роли");
    let candidate = base;
    let counter = 1;
    while (await prisma.user.findUnique({ where: { login: candidate }, select: { id: true } })) {
      candidate = `${base}${counter}`;
      counter++;
    }
    return candidate;
  }

  const existing = await prisma.user.findMany({
    where: { login: { startsWith: prefix } },
    select: { login: true },
  });

  let max = 0;
  for (const u of existing) {
    const suffix = u.login.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      max = Math.max(max, parseInt(suffix, 10));
    }
  }
  return `${prefix}${max + 1}`;
}
