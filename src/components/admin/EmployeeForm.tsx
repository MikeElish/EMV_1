"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { EmployeeInput } from "@/lib/validators/crm";
import { ASSIGNABLE_ROLES, EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABELS, ROLE_LABELS } from "@/lib/validators/crm";
import type { ActionResult } from "@/actions/crm/employees";

function formatDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  const iso = d.toISOString().slice(0, 10);
  return iso;
}

function emptyToUndefined(value: FormDataEntryValue | null): string | undefined {
  const s = String(value ?? "").trim();
  return s || undefined;
}

function emptyToDate(value: FormDataEntryValue | null): Date | undefined {
  const s = String(value ?? "").trim();
  return s ? new Date(s) : undefined;
}

export function EmployeeForm({
  initial,
  onSubmit,
  onSuccess,
  onCancel,
}: {
  initial?: Partial<EmployeeInput> & { login?: string; email?: string | null; phone?: string | null };
  onSubmit: (input: EmployeeInput) => Promise<ActionResult>;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const isNew = !initial;

  const roleOptions = useMemo(
    () => ASSIGNABLE_ROLES.filter((r) => r !== "CUSTOMER"),
    []
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const result = await onSubmit({
      employeeNumber: emptyToUndefined(formData.get("employeeNumber")),
      lastName: emptyToUndefined(formData.get("lastName")),
      firstName: emptyToUndefined(formData.get("firstName")),
      patronymic: emptyToUndefined(formData.get("patronymic")),
      birthDate: emptyToDate(formData.get("birthDate")),
      position: emptyToUndefined(formData.get("position")),
      employmentType: String(formData.get("employmentType") || "FULL_TIME") as EmployeeInput["employmentType"],
      contractNumber: emptyToUndefined(formData.get("contractNumber")),
      startDate: emptyToDate(formData.get("startDate")),
      endDate: emptyToDate(formData.get("endDate")),
      email: emptyToUndefined(formData.get("email")),
      phone: emptyToUndefined(formData.get("phone")),
      role: String(formData.get("role") || "MANAGER") as EmployeeInput["role"],
    });

    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSuccess?.();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label htmlFor="lastName" className="text-sm text-foreground/60">
            Фамилия
          </label>
          <input
            id="lastName"
            name="lastName"
            defaultValue={initial?.lastName}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="firstName" className="text-sm text-foreground/60">
            Имя
          </label>
          <input
            id="firstName"
            name="firstName"
            defaultValue={initial?.firstName}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="patronymic" className="text-sm text-foreground/60">
            Отчество
          </label>
          <input
            id="patronymic"
            name="patronymic"
            defaultValue={initial?.patronymic}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="employeeNumber" className="text-sm text-foreground/60">
            Табельный номер
          </label>
          <input
            id="employeeNumber"
            name="employeeNumber"
            defaultValue={initial?.employeeNumber}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="position" className="text-sm text-foreground/60">
            Должность
          </label>
          <input
            id="position"
            name="position"
            defaultValue={initial?.position}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div>
          <label htmlFor="birthDate" className="text-sm text-foreground/60">
            Дата рождения
          </label>
          <input
            id="birthDate"
            name="birthDate"
            type="date"
            defaultValue={formatDateInput(initial?.birthDate)}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="startDate" className="text-sm text-foreground/60">
            Начало работы
          </label>
          <input
            id="startDate"
            name="startDate"
            type="date"
            defaultValue={formatDateInput(initial?.startDate)}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
        <div>
          <label htmlFor="endDate" className="text-sm text-foreground/60">
            Окончание работы
          </label>
          <input
            id="endDate"
            name="endDate"
            type="date"
            defaultValue={formatDateInput(initial?.endDate)}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="employmentType" className="text-sm text-foreground/60">
            Тип занятости
          </label>
          <select
            id="employmentType"
            name="employmentType"
            defaultValue={initial?.employmentType ?? "FULL_TIME"}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          >
            {EMPLOYMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {EMPLOYMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="contractNumber" className="text-sm text-foreground/60">
            № договора
          </label>
          <input
            id="contractNumber"
            name="contractNumber"
            defaultValue={initial?.contractNumber}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="email" className="text-sm text-foreground/60">
            Почта
          </label>
          <input
            id="email"
            name="email"
            type="email"
            defaultValue={initial?.email ?? undefined}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
          {isNew && (
            <p className="mt-1 text-xs text-foreground/50">
              Если указать email, сотрудник получит приглашение для входа.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="phone" className="text-sm text-foreground/60">
            Телефон
          </label>
          <input
            id="phone"
            name="phone"
            defaultValue={initial?.phone ?? undefined}
            className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
          />
        </div>
      </div>

      <div>
        <label htmlFor="role" className="text-sm text-foreground/60">
          Роль пользователя
        </label>
        <select
          id="role"
          name="role"
          defaultValue={initial?.role ?? "MANAGER"}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        >
          {roleOptions.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </div>

      {initial?.login && (
        <p className="text-sm text-foreground/60">
          Логин: <span className="font-medium text-foreground">{initial.login}</span>
        </p>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-foreground px-6 py-2 font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "Сохраняем..." : "Сохранить"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-foreground/20 px-6 py-2 font-medium transition-colors hover:bg-foreground/5"
          >
            Отмена
          </button>
        )}
      </div>
    </form>
  );
}
