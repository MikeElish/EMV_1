import { NavTabs } from "@/components/admin/NavTabs";

const TABS = [
  { href: "/admin/taxi-fleet/driver-applications", label: "Заявки водителей" },
  { href: "/admin/taxi-fleet/tech", label: "Техника" },
  { href: "/admin/taxi-fleet/dispatch", label: "Диспетчерская" },
  { href: "/admin/taxi-fleet/schedule", label: "График смен" },
  { href: "/admin/taxi-fleet/glonass", label: "ГЛОНАСС" },
  { href: "/admin/taxi-fleet/fuel", label: "Заправки" },
  { href: "/admin/taxi-fleet/fines", label: "Штрафы" },
  { href: "/admin/taxi-fleet/repair", label: "Ремонт" },
  { href: "/admin/taxi-fleet/logistics", label: "Логистика" },
  { href: "/admin/taxi-fleet/settings", label: "Условия расчёта" },
];

export default function TaxiFleetLayout({ children }: { children: React.ReactNode }) {
  return <NavTabs tabs={TABS} fill>{children}</NavTabs>;
}
