import type { PaymentPurposeCategory } from "@prisma/client";

export const PAYMENT_REQUEST_STATUSES = ["Требуется оплата", "Оплачено", "Отменено"] as const;
export type PaymentRequestStatus = (typeof PAYMENT_REQUEST_STATUSES)[number];

export type PaymentRequestInput = {
  id: string | null;
  companyId: string | null;
  managerId?: string | null;
  orderId: string | null;
  /** kopecks */
  amount: number;
  vatPercent: number | null;
  vatAmount: number | null;
  purpose: string;
  purposeCategory: PaymentPurposeCategory;
  /** Финансы → Фонды: the fund it is paid from. */
  fund: string;
};
