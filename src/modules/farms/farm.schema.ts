import { z } from "zod";

export const createFarmSchema = z.object({
  farmerId: z.string().uuid("Invalid farmer ID format"),
  name: z.string().trim().min(1, "Farm name is required").max(128),
  location: z.string().trim().min(1, "Location is required").max(255),
  owner: z.string().trim().min(1, "Owner is required").max(128),
});

export const updateFarmSchema = z.object({
  name: z.string().trim().min(1).max(128).optional(),
  location: z.string().trim().min(1).max(255).optional(),
  owner: z.string().trim().min(1).max(128).optional(),
  // farmerId and tenantId are explicitly excluded to prevent ownership tampering
});

export const listFarmsQuerySchema = z.object({
  farmerId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreateFarmInput = z.infer<typeof createFarmSchema>;
export type UpdateFarmInput = z.infer<typeof updateFarmSchema>;
export type ListFarmsQuery = z.infer<typeof listFarmsQuerySchema>;
