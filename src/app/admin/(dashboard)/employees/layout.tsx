import { NavTabs } from "@/components/admin/NavTabs";

const TABS = [{ href: "/admin/employees", label: "Сотрудники" }];

export default function EmployeesLayout({ children }: { children: React.ReactNode }) {
  return <NavTabs tabs={TABS} fill>{children}</NavTabs>;
}
