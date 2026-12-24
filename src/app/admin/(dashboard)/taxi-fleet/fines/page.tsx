import { requireSection } from "@/lib/access-server";
import { prisma } from "@/lib/prisma";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { FleetFinesTable } from "@/components/admin/FleetFinesTable";
import { getMyAccess } from "@/lib/access-server";

export default async function FleetFinesPage() {
  await requireSection("taxi.logistics", "view");
  const me = await getMyAccess();
  const [fines, drivers] = await Promise.all([
    prisma.fleetFine.findMany({
      where: me?.role === "DRIVER" ? { driverId: me.userId } : undefined,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prisma.user.findMany({
      where: { role: "DRIVER" },
      select: { id: true, lastName: true, firstName: true, patronymic: true, login: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
  ]);
  return (
    <CrmPage>
      <FleetFinesTable
        fines={fines}
        isDriver={me?.role === "DRIVER"}
        drivers={drivers.map((driver) => ({
          id: driver.id,
          name: [driver.lastName, driver.firstName, driver.patronymic].filter(Boolean).join(" ") || driver.login,
        }))}
      />
    </CrmPage>
  );
}
