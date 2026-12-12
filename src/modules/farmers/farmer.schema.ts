import { z } from "zod";

export const createFarmerSchema = z.object({
  name: z.string().trim().min(1, "Farmer name is required").max(128),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain alphanumeric characters, underscores and hyphens"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  active: z.boolean().optional().default(true),
});

export const updateFarmerSchema = z.object({
  name: z.string().trim().min(1).max(128).optional(),
  password: z.string().min(6).optional(),
  active: z.boolean().optional(),
});

export const listFarmersQuerySchema = z.object({
  active: z.enum(["true", "false"]).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreateFarmerInput = z.infer<typeof createFarmerSchema>;
export type UpdateFarmerInput = z.infer<typeof updateFarmerSchema>;
export type ListFarmersQuery = z.infer<typeof listFarmersQuerySchema>;
