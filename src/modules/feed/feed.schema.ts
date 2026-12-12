import { z } from "zod";

export const saveFeedRecordSchema = z.object({
  pondId: z.string().uuid("Invalid pondId"),
  farmerId: z.string().uuid("Invalid farmerId").optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"),
  quantities: z.record(
    z.string().min(1),
    z.number().min(0, "Feed quantity must be non-negative")
  ),
  feedCodeId: z.string().uuid("Invalid feedCodeId").nullable().optional(),
  applications: z.array(z.string()).optional(),
});

export const listFeedRecordsQuerySchema = z.object({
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

export type SaveFeedRecordInput = z.infer<typeof saveFeedRecordSchema>;
export type ListFeedRecordsQuery = z.infer<typeof listFeedRecordsQuerySchema>;
