import { z } from "zod";

const nonNegativeNumberSchema = (field: string) =>
  z.union([z.number(), z.string()]).transform((val) => {
    const num = Number(val);
    if (isNaN(num) || num < 0) {
      throw new Error(`${field} must be a non-negative number`);
    }
    return num;
  });

export const createSamplingRecordSchema = z.object({
  pondId: z.string().uuid("Invalid pondId"),
  farmerId: z.string().uuid("Invalid farmerId").optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"),
  previous: nonNegativeNumberSchema("Previous ABW"),
  present: nonNegativeNumberSchema("Present ABW"),
  weightGain: nonNegativeNumberSchema("Weight Gain"),
  adg: nonNegativeNumberSchema("ADG"),
  sr: nonNegativeNumberSchema("Survival Rate (SR)"),
  biomass: nonNegativeNumberSchema("Biomass"),
  totalFeed: nonNegativeNumberSchema("Total Feed"),
  fcr: nonNegativeNumberSchema("FCR"),
});

export const updateSamplingRecordSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
    .optional(),
  previous: nonNegativeNumberSchema("Previous ABW").optional(),
  present: nonNegativeNumberSchema("Present ABW").optional(),
  weightGain: nonNegativeNumberSchema("Weight Gain").optional(),
  adg: nonNegativeNumberSchema("ADG").optional(),
  sr: nonNegativeNumberSchema("Survival Rate (SR)").optional(),
  biomass: nonNegativeNumberSchema("Biomass").optional(),
  totalFeed: nonNegativeNumberSchema("Total Feed").optional(),
  fcr: nonNegativeNumberSchema("FCR").optional(),
});

export const listSamplingRecordsQuerySchema = z.object({
  pondId: z.string().uuid("Invalid pondId").optional(),
  farmerId: z.string().uuid("Invalid farmerId").optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
    .optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "StartDate must be in YYYY-MM-DD format")
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "EndDate must be in YYYY-MM-DD format")
    .optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreateSamplingRecordInput = z.infer<typeof createSamplingRecordSchema>;
export type UpdateSamplingRecordInput = z.infer<typeof updateSamplingRecordSchema>;
export type ListSamplingRecordsQuery = z.infer<typeof listSamplingRecordsQuerySchema>;
