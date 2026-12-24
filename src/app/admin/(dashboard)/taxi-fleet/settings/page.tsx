import { requireSection } from "@/lib/access-server";
import { prisma } from "@/lib/prisma";
import { TaxiCalculationSettingsForm } from "@/components/admin/TaxiCalculationSettingsForm";

export default async function TaxiFleetSettingsPage() {
  await requireSection("taxi.settings", "view");
  const settings = await prisma.taxiCalculationSettings.findUnique({ where: { id: 1 } });

  return (
    <TaxiCalculationSettingsForm initial={settings ? {
      fuelRetentionPercent: settings.fuelRetentionPercent,
      taxiServicePercent: settings.taxiServicePercent,
      cargoServicePercent: settings.cargoServicePercent,
      serviceVatPercent: settings.serviceVatPercent,
      taxiParkOrderPercent: settings.taxiParkOrderPercent,
      taxiParkProfitPercent: settings.taxiParkProfitPercent,
      cargoParkOrderPercent: settings.cargoParkOrderPercent,
      cargoParkProfitPercent: settings.cargoParkProfitPercent,
      firstShiftFrom: settings.firstShiftFrom,
      firstShiftTo: settings.firstShiftTo,
      secondShiftFrom: settings.secondShiftFrom,
      secondShiftTo: settings.secondShiftTo,
      updatedAt: settings.updatedAt.toISOString(),
    } : null} />
  );
}
