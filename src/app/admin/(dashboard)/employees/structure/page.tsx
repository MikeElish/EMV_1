import { requireSection } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { EmployeesTabs } from "@/components/admin/EmployeesTabs";

export default async function EmployeesStructurePage() {
  await requireSection("employees.structure", "view");

  return (
    <CrmPage>
      <EmployeesTabs active="structure" />
      <div className="mt-6 rounded-md border border-foreground/10 p-6">
        <h2 className="text-lg font-semibold">Структура компании</h2>
        <p className="mt-2 text-sm text-foreground/60">
          Раздел в разработке. Здесь будет визуальная структура подразделений и должностей.
        </p>
      </div>
    </CrmPage>
  );
}
