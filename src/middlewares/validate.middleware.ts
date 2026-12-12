import type { Request, Response, NextFunction } from "express";
import type { ZodSchema } from "zod";

/**
 * Validates incoming request body against a Zod schema.
 */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({
        error: "Bad Request",
        message: "Validation failed",
        details: result.error.flatten(),
      });
      return;
    }
    req.body = result.data;
    next();
  };
}

/**
 * Validates incoming query parameters against a Zod schema.
 */
export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      res.status(400).json({
        error: "Bad Request",
        message: "Validation failed",
        details: result.error.flatten(),
      });
      return;
    }
    req.query = result.data as any;
    next();
  };
}
