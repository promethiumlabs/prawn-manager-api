import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { panchangService } from "./panchang.service.js";

const panchangDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export async function getPanchangHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawDate =
      (req.params["date"] as string | undefined) ??
      (req.query["date"] as string | undefined) ??
      "";
    const parsedDate = panchangDateSchema.parse(rawDate);
    const result = await panchangService.getPanchangForDate(parsedDate);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
