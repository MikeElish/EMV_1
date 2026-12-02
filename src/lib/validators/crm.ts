import { z } from "zod";

export const ASSIGNABLE_ROLES = [
  "ADMIN",
  "MANAGER",
  "SENIOR_MANAGER",
  "CHIEF_MANAGER",
  "SUPPLIER",
  "MECHANIC",
  "DISPATCHER",
  "ACCOUNTANT",
  "CUSTOMER",
  "DRIVER",
] as const;

export const ROLE_LABELS: Record<string, string> = {
  OWNER: "Владелец",
  ADMIN: "Администратор",
  MANAGER: "Менеджер",
  SENIOR_MANAGER: "Старший менеджер",
  CHIEF_MANAGER: "Главный менеджер",
  SUPPLIER: "Снабженец",
  MECHANIC: "Механик",
  DISPATCHER: "Диспетчер",
  ACCOUNTANT: "Бухгалтер",
  CUSTOMER: "Покупатель",
  DRIVER: "Водитель",
};

export const userSchema = z.object({
  lastName: z.string().trim().optional(),
  firstName: z.string().trim().optional(),
  patronymic: z.string().trim().optional(),
  email: z.union([z.string().trim().email("Некорректный email"), z.literal("")]).optional(),
  phone: z.string().trim().optional(),
  role: z.enum(ASSIGNABLE_ROLES),
  companyId: z.string().trim().optional(),
  password: z.union([z.string().min(6, "Минимум 6 символов"), z.literal("")]).optional(),
  // Отчёты → Бонусы: «К выплате» = this % of the profit.
  salaryPercent: z.number().min(0, "Процент не может быть отрицательным").max(100, "Не больше 100%").optional(),
  // Финансы → Зарплата: «Оклад» (kopecks) and «Должность».
  salary: z.number().int().min(0, "Оклад не может быть отрицательным").optional(),
  position: z.string().trim().max(100).optional(),
});
export type UserInput = z.infer<typeof userSchema>;

export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "OTHER"] as const;
export const EMPLOYMENT_TYPE_LABELS: Record<(typeof EMPLOYMENT_TYPES)[number], string> = {
  FULL_TIME: "Основное место работы",
  PART_TIME: "Совместительство",
  CONTRACT: "Договор подряда",
  INTERN: "Стажировка",
  OTHER: "Другое",
};

function optionalDate() {
  return z
    .union([z.string().trim().date("Некорректная дата"), z.literal("")])
    .optional()
    .transform((v) => (v ? new Date(v) : undefined));
}

export const employeeSchema = z.object({
  employeeNumber: z.string().trim().max(50).optional(),
  lastName: z.string().trim().optional(),
  firstName: z.string().trim().optional(),
  patronymic: z.string().trim().optional(),
  birthDate: optionalDate(),
  position: z.string().trim().max(100).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).default("FULL_TIME"),
  contractNumber: z.string().trim().max(100).optional(),
  startDate: optionalDate(),
  endDate: optionalDate(),
  email: z.union([z.string().trim().email("Некорректный email"), z.literal("")]).optional(),
  phone: z.string().trim().optional(),
  role: z.enum(ASSIGNABLE_ROLES).default("MANAGER"),
});
export type EmployeeInput = z.infer<typeof employeeSchema>;

export const COMPANY_PAYMENT_TYPES = ["PREPAYMENT", "DEFERRED"] as const;
export const COMPANY_PAYMENT_TYPE_LABELS: Record<(typeof COMPANY_PAYMENT_TYPES)[number], string> = {
  PREPAYMENT: "Предоплата",
  DEFERRED: "Отсрочка платежа",
};

export const COMPANY_PRICE_TYPES = ["RETAIL", "WHOLESALE", "DEALER", "TENDER", "INDIVIDUAL"] as const;
export const COMPANY_PRICE_TYPE_LABELS: Record<(typeof COMPANY_PRICE_TYPES)[number], string> = {
  RETAIL: "Розница",
  WHOLESALE: "Опт (цены сайта)",
  DEALER: "Дилер",
  TENDER: "Тендер",
  INDIVIDUAL: "Индивидуальный",
};

const companyBaseSchema = z.object({
  name: z.string().trim().min(2, "Минимум 2 символа"),
  inn: z.string().trim().optional(),
  kpp: z.string().trim().optional(),
  ogrn: z.string().trim().optional(),
  address: z.string().trim().optional(),
  country: z.string().trim().max(100).optional(),
  city: z.string().trim().max(120).optional(),
  hasContract: z.boolean().default(false),
  isOnlineStore: z.boolean().default(false),
  contract: z.string().trim().optional(),
  type: z.string().trim().optional(),
  managerId: z.string().trim().optional(),
  paymentType: z.enum(COMPANY_PAYMENT_TYPES).default("PREPAYMENT"),
  paymentDeferralDays: z.coerce.number().int().positive().optional(),
  priceType: z.enum(COMPANY_PRICE_TYPES).default("WHOLESALE"),
  individualMarkup: z.coerce.number().min(0, "Наценка не может быть отрицательной").max(1000).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.union([z.literal(""), z.string().trim().email("Некорректный e-mail контактного лица")]).optional(),
  contactPhone: z.string().trim().max(60).optional(),
});

const companyRefinements = <T extends z.ZodType<{ paymentType: string; paymentDeferralDays?: number | undefined; priceType: string; individualMarkup?: number | undefined }>>(schema: T) =>
  schema
    .refine((data) => data.paymentType !== "DEFERRED" || !!data.paymentDeferralDays, {
      message: "Укажите количество дней отсрочки",
      path: ["paymentDeferralDays"],
    })
    .refine((data) => data.priceType !== "INDIVIDUAL" || data.individualMarkup !== undefined, {
      message: "Укажите индивидуальную наценку, %",
      path: ["individualMarkup"],
    });

export const companySchema = companyRefinements(companyBaseSchema);
export type CompanyInput = z.infer<typeof companySchema>;

export const companyInfoSchema = companyRefinements(
  companyBaseSchema.omit({ hasContract: true, contract: true })
);
export type CompanyInfoInput = z.infer<typeof companyInfoSchema>;

export const companyContractSchema = z.object({
  hasContract: z.boolean().default(false),
  contract: z.string().trim().optional(),
});
export type CompanyContractInput = z.infer<typeof companyContractSchema>;

export const COMPANY_TYPE_SUGGESTIONS = ["Клиент", "Поставщик", "Перевозчик"];
