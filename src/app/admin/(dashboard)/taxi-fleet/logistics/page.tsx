import { requireSection } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { TaxiLogisticsTable } from "@/components/admin/TaxiLogisticsTable";
import { getTaxiLogistics } from "@/actions/admin/taxi-logistics";
import { getMyAccess } from "@/lib/access-server";

export default async function TaxiFleetLogisticsPage() {
  await requireSection("taxi.logistics", "view");
  const access = await getMyAccess();
  const result = await getTaxiLogistics();
  if (!result.ok) {
    return (
      <CrmPage>
        <p className="text-sm text-red-600">{result.error}</p>
      </CrmPage>
    );
  }
  return (
    <CrmPage>
      <TaxiLogisticsTable
        orders={result.orders}
        isDriver={access?.role === "DRIVER"}
        drivers={result.drivers.map((driver) => ({
          id: driver.id,
          name: [driver.lastName, driver.firstName, driver.patronymic].filter(Boolean).join(" ") || driver.login,
        }))}
      />
    </CrmPage>
  );
}
