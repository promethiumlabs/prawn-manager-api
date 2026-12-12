import { z } from "zod";

export const createTenantWithMasterSchema = z.object({
  tenantName: z.string().trim().min(1, "Business / tenant name is required").max(128).optional(),
  name: z.string().trim().min(1, "Master name is required").max(128),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain alphanumeric characters, underscores and hyphens"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  active: z.boolean().optional().default(true),
});

export const updateTenantWithMasterSchema = z.object({
  tenantName: z.string().trim().min(1).max(128).optional(),
  name: z.string().trim().min(1).max(128).optional(),
  password: z.string().min(6).optional(),
  active: z.boolean().optional(),
});

export type CreateTenantWithMasterInput = z.infer<typeof createTenantWithMasterSchema>;
export type UpdateTenantWithMasterInput = z.infer<typeof updateTenantWithMasterSchema>;
