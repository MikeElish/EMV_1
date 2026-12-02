import { z } from "zod";

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Минимум 2 символа").max(120),
  slug: z
    .string()
    .trim()
    .min(2, "Минимум 2 символа")
    .max(120)
    .regex(/^[a-z0-9-]+$/, "Только латиница, цифры и дефис"),
  metaTitle: z.string().trim().max(120).optional().or(z.literal("")),
  metaDescription: z.string().trim().max(300).optional().or(z.literal("")),
  h1: z.string().trim().max(200).optional().or(z.literal("")),
  description: z.string().trim().max(5000).optional().or(z.literal("")),
});

export type CategoryInput = z.infer<typeof categorySchema>;
