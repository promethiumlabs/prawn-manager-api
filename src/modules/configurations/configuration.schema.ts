import { z } from "zod";
import { ConfigType } from "@prisma/client";

export const createConfigurationSchema = z.object({
  type: z.nativeEnum(ConfigType),
  name: z.string().trim().min(1, "Name is required").max(128),
  time: z.string().trim().max(10).optional().nullable(),
  active: z.boolean().optional().default(true),
});

export const updateConfigurationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(128).optional(),
  time: z.string().trim().max(10).optional().nullable(),
  active: z.boolean().optional(),
});

export const listConfigurationsQuerySchema = z.object({
  type: z.nativeEnum(ConfigType).optional(),
  active: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
});

export const createAssignmentSchema = z
  .object({
    farmerId: z.string().uuid("Invalid farmerId").optional().nullable(),
    pondId: z.string().uuid("Invalid pondId").optional().nullable(),
  })
  .refine(
    (data) => (data.farmerId && !data.pondId) || (!data.farmerId && data.pondId),
    {
      message: "Assignment must specify exactly one target: either farmerId or pondId",
    }
  );

export const applicableConfigurationsQuerySchema = z.object({
  farmerId: z.string().uuid("Invalid farmerId").optional(),
  pondId: z.string().uuid("Invalid pondId").optional(),
});

export type CreateConfigurationInput = z.infer<typeof createConfigurationSchema>;
export type UpdateConfigurationInput = z.infer<typeof updateConfigurationSchema>;
export type ListConfigurationsQuery = z.infer<typeof listConfigurationsQuerySchema>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type ApplicableConfigurationsQuery = z.infer<typeof applicableConfigurationsQuerySchema>;
