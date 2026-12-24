import { requireSection } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { TaxiScheduleClient } from "@/components/admin/TaxiScheduleClient";
import { getTaxiShiftData } from "@/actions/admin/taxi-shifts";

export default async function TaxiSchedulePage() {
  await requireSection("taxi.schedule", "view");
  const data = await getTaxiShiftData();
  if (!data.ok) {
    return <CrmPage><p className="text-sm text-red-600">{data.error}</p></CrmPage>;
  }
  return (
    <CrmPage>
      <TaxiScheduleClient
        shifts={data.shifts.map((shift) => ({
          id: shift.id,
          date: shift.date.toISOString(),
          type: shift.type,
          status: shift.status,
          vehicleId: shift.vehicleId,
          vehicleName: `${shift.vehicle.brand} ${shift.vehicle.model} · ${shift.vehicle.licensePlate}`,
          driverId: shift.driverId,
          driverName: [shift.driver.lastName, shift.driver.firstName, shift.driver.patronymic].filter(Boolean).join(" ") || shift.driver.login,
          startAt: shift.startAt.toISOString(),
          endAt: shift.endAt.toISOString(),
          comment: shift.comment,
        }))}
        drivers={data.drivers.map((driver) => ({
          id: driver.id,
          name: [driver.lastName, driver.firstName, driver.patronymic].filter(Boolean).join(" ") || driver.login,
        }))}
        vehicles={data.vehicles.map((vehicle) => ({
          id: vehicle.id,
          name: `${vehicle.brand} ${vehicle.model} · ${vehicle.licensePlate}`,
          status: vehicle.status,
        }))}
        repairs={data.repairs.map((repair) => ({
          vehicleId: repair.vehicleId,
          date: repair.date.toISOString(),
        }))}
      />
    </CrmPage>
  );
}
