"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { key: "staff", label: "Сотрудники", href: "/admin/employees" },
  { key: "timesheet", label: "Табель", href: "/admin/employees/timesheet" },
  { key: "structure", label: "Структура", href: "/admin/employees/structure" },
] as const;

export function EmployeesTabs({ active }: { active?: (typeof TABS)[number]["key"] }) {
  const pathname = usePathname();
  const current = active ?? TABS.find((t) => pathname === t.href || pathname.startsWith(t.href + "/"))?.key ?? "staff";

  return (
    <div className="flex gap-4 border-b border-foreground/10">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition-colors ${
            current === tab.key
              ? "border-foreground text-foreground"
              : "border-transparent text-foreground/50 hover:text-foreground"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
