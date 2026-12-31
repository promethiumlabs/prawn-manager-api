import { ExpensePaymentMethod } from "@prisma/client";
import { z } from "zod";

export const dateSchema = z.string().refine((value) => {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid calendar date (YYYY-MM-DD)");

export const idSchema = z.string().uuid();
export const normalizeName = (value: string) => value.trim().replace(/\s+/gu, " ");
const name = z.string().transform(normalizeName).pipe(z.string().min(1).max(128));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable()
    .optional();

export const expenseInput = z
  .object({
    categoryId: idSchema,
    expenseDate: dateSchema,
    title: name,
    amount: z
      .string()
      .regex(/^\d{1,12}(\.\d{1,2})?$/, "Use up to 12 whole digits and two decimal places")
      .refine((value) => /[1-9]/.test(value), "Amount must be positive"),
    paymentMethod: z.nativeEnum(ExpensePaymentMethod).nullable().optional(),
    paidTo: optionalText(128),
    referenceNumber: optionalText(128),
    notes: optionalText(2000),
  })
  .strict();

export const updateExpenseInput = expenseInput
  .partial()
  .refine((input) => Object.keys(input).length > 0, "Provide at least one field to update");
export const createCategoryInput = z.object({ name }).strict();
export const updateCategoryInput = z
  .object({ name: name.optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((input) => Object.keys(input).length > 0, "Provide a category change");
const queryText = z.string().trim().max(128).optional();
export const categoryQuery = z.object({ q: queryText });
export const suggestionsQuery = z.object({
  kind: z.enum(["category", "title", "paidTo"]),
  q: queryText,
});
export const reportQuery = z.object({
  range: z
    .enum([
      "today",
      "yesterday",
      "thisWeek",
      "lastWeek",
      "thisMonth",
      "lastMonth",
      "thisYear",
      "all",
      "custom",
    ])
    .default("all"),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  q: queryText,
  categoryId: idSchema.optional(),
  paymentMethod: z.union([z.nativeEnum(ExpensePaymentMethod), z.literal("UNSPECIFIED")]).optional(),
});
const validRange = ({ range, from, to }: z.infer<typeof reportQuery>) =>
  range !== "custom" || Boolean(from && to && from <= to);
const rangeError = "Custom range requires an ordered start and end date";
export const filterQuery = reportQuery.refine(validRange, rangeError);
export const expenseListQuery = reportQuery
  .extend({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.enum(["date", "amount"]).default("date"),
    direction: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(validRange, rangeError);
export const exportQuery = reportQuery
  .extend({
    format: z.enum(["csv", "report"]).default("csv"),
    sort: z.enum(["date", "amount"]).default("date"),
    direction: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(validRange, rangeError);

export type ExpenseInput = z.infer<typeof expenseInput>;
export type ExpenseUpdate = z.infer<typeof updateExpenseInput>;
export type CategoryUpdate = z.infer<typeof updateCategoryInput>;
export type ReportFilter = z.infer<typeof filterQuery>;
export type ExpenseSort = Pick<z.infer<typeof expenseListQuery>, "sort" | "direction">;
