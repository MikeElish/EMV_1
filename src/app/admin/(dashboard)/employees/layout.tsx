import { NavTabs } from "@/components/admin/NavTabs";

const TABS = [
  { href: "/admin/employees", label: "Сотрудники" },
  { href: "/admin/employees/timesheet", label: "Табель" },
  { href: "/admin/employees/structure", label: "Структура" },
];

export default function EmployeesLayout({ children }: { children: React.ReactNode }) {
  return <NavTabs tabs={TABS} fill>{children}</NavTabs>;
}
