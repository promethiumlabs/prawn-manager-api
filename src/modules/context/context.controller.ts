import type { Request, Response, NextFunction } from "express";
import { contextService } from "./context.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";

export class ContextController {
  async getSelection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = req.user as AuthenticatedUser;
      const farmerId = req.query["farmerId"] as string | undefined;
      const tenantId = req.query["tenantId"] as string | undefined;

      const selection = await contextService.getSelection(user, farmerId, tenantId);
      if (!selection) {
        res.status(404).json({
          error: "Not Found",
          message: "No active farmer context available",
        });
        return;
      }

      res.status(200).json(selection);
    } catch (error) {
      next(error);
    }
  }

  async updateSelection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = req.user as AuthenticatedUser;
      const selection = await contextService.updateSelection(user, req.body);
      res.status(200).json(selection);
    } catch (error) {
      next(error);
    }
  }
}

export const contextController = new ContextController();
