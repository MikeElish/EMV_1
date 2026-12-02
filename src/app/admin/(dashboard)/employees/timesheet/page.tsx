import { requireSection } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { EmployeesTabs } from "@/components/admin/EmployeesTabs";

export default async function EmployeesTimesheetPage() {
  await requireSection("employees.timesheet", "view");

  return (
    <CrmPage>
      <h1 className="text-2xl font-bold">Штат</h1>
      <EmployeesTabs active="timesheet" />
      <div className="mt-6 rounded-md border border-foreground/10 p-6">
        <p className="text-sm text-foreground/60">
          Раздел в разработке. Здесь будет формирование табеля по сотрудникам.
        </p>
      </div>
    </CrmPage>
  );
}
