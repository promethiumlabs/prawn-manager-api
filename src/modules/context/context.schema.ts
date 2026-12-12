import { z } from "zod";

export const updateSelectionSchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID format").optional(),
  farmerId: z.string().uuid("Invalid farmer ID format").optional(),
  farmId: z.string().uuid("Invalid farm ID format").nullable().optional(),
  pondId: z.string().uuid("Invalid pond ID format").nullable().optional(),
  lastDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "lastDate must be formatted as YYYY-MM-DD")
    .nullable()
    .optional(),
});

export const getSelectionQuerySchema = z.object({
  tenantId: z.string().uuid("Invalid tenant ID format").optional(),
  farmerId: z.string().uuid("Invalid farmer ID format").optional(),
});
