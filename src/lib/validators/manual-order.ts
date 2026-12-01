import { z } from "zod";

export const PRICE_TYPES = ["retail", "wholesale", "dealer", "tender", "individual"] as const;
export const priceTypeSchema = z.enum(PRICE_TYPES).optional();
export type PriceType = (typeof PRICE_TYPES)[number];
export const PRICE_TYPE_LABELS: Record<PriceType, string> = {
  retail: "Розница",
  wholesale: "Опт",
  dealer: "Дилер",
  tender: "Тендер",
  individual: "Индивидуальный",
};
/** Company.priceType → the order window's price type. */
export const COMPANY_PRICE_TYPE: Record<"RETAIL" | "WHOLESALE" | "DEALER" | "TENDER" | "INDIVIDUAL", PriceType> = {
  RETAIL: "retail",
  WHOLESALE: "wholesale",
  DEALER: "dealer",
  TENDER: "tender",
  INDIVIDUAL: "individual",
};

const manualOrderFieldsSchema = z.object({
  // Set when an existing Покупатель was picked -- the order then shows up
  // in their "Мои заказы". Empty for a new buyer (stored like a guest order).
  customerId: z.string().trim().optional(),
  // A client company picked instead (nobody from it has an account): its
  // payment terms (Отсрочка) apply to the order.
  companyId: z.string().trim().optional(),
  customerName: z.string().trim().min(2, "Укажите покупателя").max(120),
  customerPhone: z.string().trim().min(5, "Укажите телефон покупателя").max(30),
  customerEmail: z.string().trim().email("Укажите корректный e-mail покупателя"),
  deliveryNote: z.string().trim().max(500).optional(),
  comment: z.string().trim().max(2000).optional(),
  deliveryPaidByRecipient: z.boolean().default(true),
  priceType: priceTypeSchema,
  items: z
    .array(
      z.object({
        productId: z.string().min(1, "Выберите товар в каждой строке"),
        offerId: z.string().trim().min(1).optional(),
        quantity: z.number().int().min(1, "Количество должно быть не меньше 1").max(9999),
        price: z.number().int().min(0, "Цена не может быть отрицательной"),
      })
    )
    .min(1, "Добавьте хотя бы одну позицию"),
});

const oneBuyer = (input: { customerId?: string; companyId?: string }) =>
  !(input.customerId && input.companyId);

export const manualOrderSchema = manualOrderFieldsSchema.refine(oneBuyer, {
  message: "Выберите одного покупателя",
});

export const ownCompanyManualOrderSchema = manualOrderFieldsSchema
  .extend({
    customerPhone: z.string().trim().max(30).optional().default(""),
    customerEmail: z.string().trim().email("Укажите корректный e-mail покупателя").or(z.literal("")).optional().default(""),
  })
  .refine(oneBuyer, { message: "Выберите одного покупателя" });

export type ManualOrderInput = z.infer<typeof manualOrderSchema>;
export type ManualOrderRecordInput =
  | z.input<typeof manualOrderSchema>
  | z.input<typeof ownCompanyManualOrderSchema>;
