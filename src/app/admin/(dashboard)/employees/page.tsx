import { requireSection } from "@/lib/access-server";
import { prisma } from "@/lib/prisma";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { EmployeesTable } from "@/components/admin/EmployeesTable";

export default async function EmployeesPage() {
  await requireSection("employees.staff", "view");

  const employees = await prisma.employee.findMany({
    include: {
      user: {
        select: {
          id: true,
          login: true,
          email: true,
          phone: true,
          role: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return (
    <CrmPage>
      <h1 className="text-2xl font-bold">Сотрудники</h1>
      <div className="mt-4">
        <EmployeesTable
          employees={employees.map((e) => ({
            ...e,
            birthDate: e.birthDate?.toISOString() ?? null,
            startDate: e.startDate?.toISOString() ?? null,
            endDate: e.endDate?.toISOString() ?? null,
          }))}
        />
      </div>
    </CrmPage>
  );
}
