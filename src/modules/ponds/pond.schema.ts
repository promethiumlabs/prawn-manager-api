import { z } from "zod";

export const createPondSchema = z.object({
  farmId: z.string().uuid("Invalid farm ID format"),
  farmerId: z.string().uuid("Invalid farmer ID format").optional(),
  number: z.string().trim().min(1, "Pond number is required").max(64),
  wsa: z.coerce.number().positive("WSA must be positive"),
  stocking: z.coerce.number().int().positive("Stocking count must be positive"),
  density: z.coerce.number().positive("Density must be positive"),
  stockingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Stocking date must be YYYY-MM-DD"),
  waterSource: z.string().trim().min(1).max(64),
  waterOther: z.string().trim().max(255).optional().default(""),
  salinity: z.string().trim().min(1).max(64),
  soil: z.string().trim().min(1).max(64),
  soilOther: z.string().trim().max(255).optional().default(""),
  preparation: z.record(z.any()).optional().default({}),
  waterPreparation: z.record(z.any()).optional().default({}),
});

export const updatePondSchema = z.object({
  number: z.string().trim().min(1).max(64).optional(),
  wsa: z.coerce.number().positive().optional(),
  stocking: z.coerce.number().int().positive().optional(),
  density: z.coerce.number().positive().optional(),
  stockingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  waterSource: z.string().trim().min(1).max(64).optional(),
  waterOther: z.string().trim().max(255).optional(),
  salinity: z.string().trim().min(1).max(64).optional(),
  soil: z.string().trim().min(1).max(64).optional(),
  soilOther: z.string().trim().max(255).optional(),
  preparation: z.record(z.any()).optional(),
  waterPreparation: z.record(z.any()).optional(),
  // farmId, farmerId, and tenantId are omitted to prevent ownership tampering
});

export const listPondsQuerySchema = z.object({
  farmId: z.string().uuid().optional(),
  farmerId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreatePondInput = z.infer<typeof createPondSchema>;
export type UpdatePondInput = z.infer<typeof updatePondSchema>;
export type ListPondsQuery = z.infer<typeof listPondsQuerySchema>;
