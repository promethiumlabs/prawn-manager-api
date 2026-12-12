import { z } from "zod";

export const createProductSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Product code is required")
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, "Code must contain only letters, numbers, hyphens or underscores"),
  name: z.string().trim().min(1, "Product name is required").max(100),
  unit: z.string().trim().min(1, "Unit is required").max(20),
  initialStock: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform((val) => {
      const num = Number(val);
      if (isNaN(num) || num < 0) {
        throw new Error("Initial stock must be a non-negative number");
      }
      return num;
    }),
  lowStock: z
    .union([z.number(), z.string()])
    .optional()
    .default(0)
    .transform((val) => {
      const num = Number(val);
      if (isNaN(num) || num < 0) {
        throw new Error("Low stock threshold must be a non-negative number");
      }
      return num;
    }),
  active: z.boolean().optional().default(true),
});

export const updateProductSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Product code is required")
      .max(50)
      .regex(/^[A-Za-z0-9_-]+$/, "Code must contain only letters, numbers, hyphens or underscores")
      .optional(),
    name: z.string().trim().min(1, "Product name is required").max(100).optional(),
    unit: z.string().trim().min(1, "Unit is required").max(20).optional(),
    lowStock: z
      .union([z.number(), z.string()])
      .optional()
      .transform((val) => {
        if (val === undefined) return undefined;
        const num = Number(val);
        if (isNaN(num) || num < 0) {
          throw new Error("Low stock threshold must be a non-negative number");
        }
        return num;
      }),
    active: z.boolean().optional(),
    stock: z.any().optional(), // Disallowed in business logic
  })
  .refine((data) => data.stock === undefined, {
    message: "Direct modification of product stock is prohibited. Stock must be changed via inventory movements.",
  });

export const listProductsQuerySchema = z.object({
  search: z.string().trim().optional(),
  active: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
  lowStockOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => val === "true"),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
