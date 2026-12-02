"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CrmTableScroll, STICKY_THEAD } from "@/components/admin/CrmTableFrame";
import { Modal } from "@/components/Modal";
import { TableSearchInput } from "@/components/admin/TableSearchInput";
import { EmployeeForm } from "@/components/admin/EmployeeForm";
import { DeleteButton } from "@/components/admin/DeleteButton";
import { createEmployee, updateEmployee, deleteEmployee } from "@/actions/crm/employees";
import { EMPLOYMENT_TYPE_LABELS, ROLE_LABELS } from "@/lib/validators/crm";
import type { EmployeeInput } from "@/lib/validators/crm";
import type { EmploymentType, Role } from "@prisma/client";
import { useRememberedState } from "@/components/admin/AdminPlaces";
type EmployeeRow = {
  id: string;
  employeeNumber: string | null;
  lastName: string | null;
  firstName: string | null;
  patronymic: string | null;
  birthDate: string | null;
  position: string | null;
  employmentType: EmploymentType;
  contractNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  user: {
    id: string;
    login: string;
    email: string | null;
    phone: string | null;
    role: Role;
  };
};

function fullName(e: EmployeeRow): string {
  return [e.lastName, e.firstName, e.patronymic].filter(Boolean).join(" ") || "—";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ru-RU");
}

function age(value: string | null | undefined): string {
  if (!value) return "—";
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return "—";
  const today = new Date();
  let years = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    years--;
  }
  return years >= 0 ? String(years) : "—";
}

export function EmployeesTable({ employees }: { employees: EmployeeRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<EmployeeRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useRememberedState("employeesSearch", "");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter((e) =>
      [
        e.employeeNumber,
        e.lastName,
        e.firstName,
        e.patronymic,
        e.position,
        e.contractNumber,
        e.user.login,
        e.user.email,
        e.user.phone,
        ROLE_LABELS[e.user.role],
        EMPLOYMENT_TYPE_LABELS[e.employmentType],
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [employees, search]);

  function close() {
    setSelected(null);
    setCreating(false);
    router.refresh();
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCreating(true)}
            aria-label="Добавить сотрудника"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-green-600 text-lg font-bold leading-none text-white transition-opacity hover:opacity-90"
          >
            +
          </button>
          <h1 className="text-lg font-semibold">Сотрудники</h1>
        </div>
        <TableSearchInput value={search} onChange={setSearch} placeholder="Поиск по сотрудникам..." />
      </div>

      {employees.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/40">Сотрудников пока нет.</p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/40">Ничего не найдено.</p>
      ) : (
        <CrmTableScroll>
          <table className="w-full text-sm">
            <thead className={STICKY_THEAD}>
              <tr className="border-b border-foreground/10 text-left text-foreground/50">
                <th className="py-2 pr-4">Табельный номер</th>
                <th className="py-2 pr-4">ФИО</th>
                <th className="py-2 pr-4">Должность</th>
                <th className="py-2 pr-4">Дата рождения</th>
                <th className="py-2 pr-4">Полных лет</th>
                <th className="py-2 pr-4">Тип занятости</th>
                <th className="py-2 pr-4">№ договора</th>
                <th className="py-2 pr-4">Начало работы</th>
                <th className="py-2 pr-4">Окончание работы</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr
                  key={e.id}
                  onClick={() => setSelected(e)}
                  className="cursor-pointer border-b border-foreground/10 hover:bg-foreground/5"
                >
                  <td className="py-2 pr-4">{e.employeeNumber ?? "—"}</td>
                  <td className="py-2 pr-4">{fullName(e)}</td>
                  <td className="py-2 pr-4">{e.position ?? "—"}</td>
                  <td className="py-2 pr-4">{formatDate(e.birthDate)}</td>
                  <td className="py-2 pr-4">{age(e.birthDate)}</td>
                  <td className="py-2 pr-4">{EMPLOYMENT_TYPE_LABELS[e.employmentType]}</td>
                  <td className="py-2 pr-4">{e.contractNumber ?? "—"}</td>
                  <td className="py-2 pr-4">{formatDate(e.startDate)}</td>
                  <td className="py-2 pr-4">{formatDate(e.endDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CrmTableScroll>
      )}

      {creating && (
        <Modal onClose={() => setCreating(false)} maxWidthClassName="max-w-2xl">
          <h2 className="text-xl font-bold">Новый сотрудник</h2>
          <div className="mt-4">
            <EmployeeForm
              onSubmit={createEmployee}
              onSuccess={close}
              onCancel={() => setCreating(false)}
            />
          </div>
        </Modal>
      )}

      {selected && (
        <Modal onClose={() => setSelected(null)} maxWidthClassName="max-w-2xl">
          <h2 className="text-xl font-bold">Сотрудник: {fullName(selected)}</h2>
          <div className="mt-4">
            <EmployeeForm
              initial={{
                employeeNumber: selected.employeeNumber ?? undefined,
                lastName: selected.lastName ?? undefined,
                firstName: selected.firstName ?? undefined,
                patronymic: selected.patronymic ?? undefined,
                birthDate: selected.birthDate ? new Date(selected.birthDate) : undefined,
                position: selected.position ?? undefined,
                employmentType: selected.employmentType,
                contractNumber: selected.contractNumber ?? undefined,
                startDate: selected.startDate ? new Date(selected.startDate) : undefined,
                endDate: selected.endDate ? new Date(selected.endDate) : undefined,
                email: selected.user.email ?? undefined,
                phone: selected.user.phone ?? undefined,
                role: selected.user.role as EmployeeInput["role"],
                login: selected.user.login,
              }}
              onSubmit={(input) => updateEmployee(selected.id, input)}
              onSuccess={close}
              onCancel={() => setSelected(null)}
            />
          </div>

          <div className="mt-6 flex items-center justify-between">
            <Link
              href={`/admin/crm/users`}
              onClick={() => setSelected(null)}
              className="text-sm text-foreground/60 underline hover:text-foreground"
            >
              Перейти к пользователям
            </Link>
            <DeleteButton
              action={async () => {
                const result = await deleteEmployee(selected.id);
                if (result.ok) close();
                return result;
              }}
              confirmText={`Удалить сотрудника «${fullName(selected)}» и его учётную запись?`}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            />
          </div>
        </Modal>
      )}
    </>
  );
}
