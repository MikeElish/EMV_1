import type { Role } from "@prisma/client";

// Карточка пользователя → Доступ: every section of the admin with its own
// level. Shared by the proxy (pages), the server actions and the UI (menus,
// «только просмотр» banner).

export type AccessLevel = "edit" | "view" | "hide";
export const ACCESS_LEVEL_LABELS: Record<AccessLevel, string> = {
  edit: "Редактирование",
  view: "Просмотр",
  hide: "Скрыть",
};
const RANK: Record<AccessLevel, number> = { hide: 0, view: 1, edit: 2 };

export type AccessSection = { key: string; label: string; path: string };
export type AccessGroup = { label: string; path: string; sections: AccessSection[] };

export const ACCESS_GROUPS: AccessGroup[] = [
  { label: "Дашборд", path: "/admin", sections: [{ key: "dashboard", label: "Дашборд", path: "/admin" }] },
  { label: "Задачи", path: "/admin/tasks", sections: [{ key: "tasks", label: "Задачи", path: "/admin/tasks" }] },
  {
    label: "CRM",
    path: "/admin/crm",
    sections: [
      { key: "crm.users", label: "Пользователи", path: "/admin/crm/users" },
      { key: "crm.companies", label: "Компании", path: "/admin/crm/companies" },
      { key: "crm.orders", label: "Заказы", path: "/admin/crm/orders" },
      { key: "crm.products", label: "Товары", path: "/admin/crm/products" },
      { key: "crm.services", label: "Услуги", path: "/admin/crm/services" },
      { key: "crm.categories", label: "Категории", path: "/admin/crm/categories" },
      { key: "crm.search", label: "Поиск", path: "/admin/crm/search" },
      { key: "crm.price-check", label: "Проценка", path: "/admin/crm/price-check" },
      { key: "crm.supplier-orders", label: "Заказ поставщику", path: "/admin/crm/supplier-orders" },
      { key: "crm.extra-costs", label: "Доп.расходы", path: "/admin/crm/extra-costs" },
      { key: "crm.claims", label: "Рекламации", path: "/admin/crm/claims" },
      { key: "crm.newsletter", label: "Рассылка", path: "/admin/crm/newsletter" },
    ],
  },
  {
    label: "Штат",
    path: "/admin/employees",
    sections: [
      { key: "employees.staff", label: "Сотрудники", path: "/admin/employees" },
      { key: "employees.timesheet", label: "Табель", path: "/admin/employees/timesheet" },
      { key: "employees.structure", label: "Структура", path: "/admin/employees/structure" },
    ],
  },
  {
    label: "Финансы",
    path: "/admin/finance",
    sections: [
      { key: "finance.payment-requests", label: "Заявки на оплату", path: "/admin/finance/payment-requests" },
      { key: "finance.summary", label: "Сводный отчёт", path: "/admin/finance/summary" },
      { key: "finance.funds", label: "Фонды", path: "/admin/finance/funds" },
      { key: "finance.bonuses", label: "Бонусы", path: "/admin/finance/bonuses" },
      { key: "finance.payroll", label: "Зарплата", path: "/admin/finance/payroll" },
      { key: "finance.taxes", label: "Налоги", path: "/admin/finance/taxes" },
    ],
  },
  {
    label: "Склад",
    path: "/admin/warehouse",
    sections: [
      { key: "warehouse.stock", label: "Остатки", path: "/admin/warehouse" },
      { key: "warehouse.receipts", label: "Поступление", path: "/admin/warehouse/receipts" },
      { key: "warehouse.handover", label: "Выдача", path: "/admin/warehouse/handover" },
      { key: "warehouse.adjustments", label: "Списание/Оприходование", path: "/admin/warehouse/adjustments" },
      { key: "warehouse.replenishment", label: "Пополнение остатков", path: "/admin/warehouse/replenishment" },
      { key: "warehouse.partner-network", label: "Партнёрская сеть", path: "/admin/warehouse/partner-network" },
    ],
  },
  {
    label: "Таксопарк",
    path: "/admin/taxi-fleet",
    sections: [
      { key: "taxi.driver-applications", label: "Заявки водителей", path: "/admin/taxi-fleet/driver-applications" },
      { key: "taxi.tech", label: "Техника", path: "/admin/taxi-fleet/tech" },
      { key: "taxi.dispatch", label: "Диспетчерская", path: "/admin/taxi-fleet/dispatch" },
      { key: "taxi.schedule", label: "График смен", path: "/admin/taxi-fleet/schedule" },
      { key: "taxi.glonass", label: "ГЛОНАСС", path: "/admin/taxi-fleet/glonass" },
      { key: "taxi.fuel", label: "Заправки", path: "/admin/taxi-fleet/fuel" },
      { key: "taxi.repair", label: "Ремонт", path: "/admin/taxi-fleet/repair" },
      { key: "taxi.logistics", label: "Логистика", path: "/admin/taxi-fleet/logistics" },
      { key: "taxi.settings", label: "Настройки", path: "/admin/taxi-fleet/settings" },
    ],
  },
  {
    label: "Документооборот",
    path: "/admin/documents",
    sections: [{ key: "documents", label: "Документооборот", path: "/admin/documents" }],
  },
  {
    label: "Отчёты",
    path: "/admin/reports",
    sections: [
      { key: "reports.salary", label: "Бонусы", path: "/admin/reports/bonuses" },
      { key: "reports.execution", label: "Выполнение", path: "/admin/reports/execution" },
      { key: "reports.analytics", label: "Аналитика", path: "/admin/reports/analytics" },
      { key: "reports.movements", label: "Движение товаров", path: "/admin/reports/movements" },
    ],
  },
  { label: "Почта", path: "/admin/mail", sections: [{ key: "mail", label: "Почта", path: "/admin/mail" }] },
  {
    label: "Настройки",
    path: "/admin/settings",
    sections: [
      { key: "settings.site", label: "Сайт", path: "/admin/settings/site" },
      { key: "settings.mail", label: "Почта", path: "/admin/settings/mail" },
      { key: "settings.prices", label: "Цены", path: "/admin/settings/prices" },
      { key: "settings.glonass", label: "ГЛОНАСС", path: "/admin/settings/glonass" },
      { key: "settings.yandex-fleet", label: "Яндекс.Флот", path: "/admin/settings/yandex-fleet" },
      { key: "settings.1c", label: "1С", path: "/admin/settings/1c" },
      { key: "settings.warehouses", label: "Склады", path: "/admin/settings/warehouses" },
      { key: "settings.banks", label: "Банки", path: "/admin/settings/banks" },
      { key: "settings.cashbox", label: "Касса и СБП", path: "/admin/settings/cashbox" },
      { key: "settings.access", label: "Доступ", path: "/admin/settings/access" },
    ],
  },
];

export const ACCESS_SECTIONS: AccessSection[] = ACCESS_GROUPS.flatMap((g) => g.sections);
export type AccessMap = Record<string, AccessLevel>;

/** Before anything is set: Почта for every employee, the rest closed (as it was). */
export function defaultLevel(key: string): AccessLevel {
  if (key === "mail") return "edit";
  if (key === "tasks") return "view";
  return "hide";
}

const isLevel = (v: unknown): v is AccessLevel => v === "edit" || v === "view" || v === "hide";

/** Отчёты was one section before its tabs: what was set for it holds for each tab. */
function legacy(own: Record<string, unknown>, byRole: Record<string, unknown>, key: string): unknown {
  if (key.startsWith("warehouse.")) {
    return isLevel(own.warehouse) ? own.warehouse : byRole.warehouse;
  }
  if (key.startsWith("employees.")) {
    return isLevel(own["crm.employees"]) ? own["crm.employees"] : byRole["crm.employees"];
  }
  if (key === "finance.bonuses") {
    return isLevel(own["finance.payroll"]) ? own["finance.payroll"] : byRole["finance.payroll"];
  }
  if (!key.startsWith("reports.")) return undefined;
  return isLevel(own.reports) ? own.reports : byRole.reports;
}

const asRecord = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Roles whose access is set up (the owner has everything, customers nothing). */
export const isConfigurableRole = (role: Role) => role !== "OWNER" && role !== "CUSTOMER";

/**
 * Every section's level for this user: their own card (`stored`), else
 * the role template (Настройки → Доступ), else the default. The owner always
 * has everything.
 */
export function resolveAccess(role: Role, stored: unknown, template?: unknown): AccessMap {
  const own = asRecord(stored);
  const byRole = asRecord(template);
  return Object.fromEntries(
    ACCESS_SECTIONS.map((s) => {
      if (role === "OWNER") return [s.key, "edit"];
      if (role === "CUSTOMER") return [s.key, "hide"];
      const v = isLevel(own[s.key]) ? own[s.key] : isLevel(byRole[s.key]) ? byRole[s.key] : legacy(own, byRole, s.key);
      return [s.key, isLevel(v) ? v : defaultLevel(s.key)];
    })
  );
}

/** A full, valid map from what a form sent -- null if anything is off. */
export function parseAccessMap(input: unknown): AccessMap | null {
  const raw = asRecord(input);
  const out: AccessMap = {};
  for (const s of ACCESS_SECTIONS) {
    const v = raw[s.key];
    if (!isLevel(v)) return null;
    out[s.key] = v;
  }
  return out;
}

export const sameAccess = (a: AccessMap, b: AccessMap) => ACCESS_SECTIONS.every((s) => a[s.key] === b[s.key]);

export const atLeast = (level: AccessLevel, needed: AccessLevel) => RANK[level] >= RANK[needed];

/** The section a page belongs to (null: not an access-controlled page). */
export function sectionOfPath(pathname: string): AccessSection | null {
  if (pathname === "/admin" || pathname === "/admin/") return ACCESS_SECTIONS[0];
  if (pathname.startsWith("/admin/mail-attachment")) return ACCESS_SECTIONS.find((s) => s.key === "mail")!;
  let best: AccessSection | null = null;
  for (const s of ACCESS_SECTIONS) {
    if (s.path === "/admin") continue;
    if ((pathname === s.path || pathname.startsWith(s.path + "/")) && (!best || s.path.length > best.path.length)) best = s;
  }
  return best;
}

/** The group a path is the root of (/admin/crm → CRM), if any. */
export function groupOfRoot(pathname: string): AccessGroup | null {
  const p = pathname.replace(/\/$/, "");
  return ACCESS_GROUPS.find((g) => g.path === p && g.path !== "/admin" && g.sections.length > 1) ?? null;
}

/** Where a user lands: the first section they may see -- in `group`, or anywhere. */
export function firstVisible(access: AccessMap, group?: AccessGroup | null): string | null {
  const list = group ? group.sections : ACCESS_SECTIONS;
  return list.find((s) => access[s.key] !== "hide")?.path ?? null;
}
