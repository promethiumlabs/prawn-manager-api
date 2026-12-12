import { z } from "zod";
import { MovementKind } from "@prisma/client";

export const createStockMovementSchema = z
  .object({
    productId: z.string().uuid("Invalid productId"),
    farmerId: z.string().uuid("Invalid farmerId").optional().nullable(),
    kind: z.nativeEnum(MovementKind),
    quantity: z
      .union([z.number(), z.string()])
      .transform((val) => {
        const num = Number(val);
        if (isNaN(num) || num <= 0) {
          throw new Error("Quantity must be a positive number greater than 0");
        }
        return num;
      }),
    date: z
      .string()
      .datetime({ offset: true })
      .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
      .optional()
      .transform((val) => (val ? new Date(val) : new Date())),
  })
  .refine(
    (data) => {
      // For Supply movements, farmerId is recommended/expected for distribution tracking
      if (data.kind === MovementKind.Supply && !data.farmerId) {
        return false;
      }
      return true;
    },
    {
      message: "Farmer ID is required for Supply (distribution) movements",
      path: ["farmerId"],
    }
  );

export const listStockMovementsQuerySchema = z.object({
  productId: z.string().uuid("Invalid productId").optional(),
  farmerId: z.string().uuid("Invalid farmerId").optional(),
  kind: z.nativeEnum(MovementKind).optional(),
  startDate: z
    .string()
    .optional()
    .transform((val) => (val ? new Date(val) : undefined)),
  endDate: z
    .string()
    .optional()
    .transform((val) => (val ? new Date(val) : undefined)),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreateStockMovementInput = z.infer<typeof createStockMovementSchema>;
export type ListStockMovementsQuery = z.infer<typeof listStockMovementsQuerySchema>;
