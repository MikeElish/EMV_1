import { requireSection } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";

export default async function EmployeesStructurePage() {
  await requireSection("employees.structure", "view");

  return (
    <CrmPage>
      <div className="mt-6 rounded-md border border-foreground/10 p-6">
        <p className="text-sm text-foreground/60">
          Раздел в разработке. Здесь будет визуальная структура подразделений и должностей.
        </p>
      </div>
    </CrmPage>
  );
}
