import type { Request, Response, NextFunction } from "express";
import { tenantService } from "./tenant.service.js";
import type {
  CreateTenantWithMasterInput,
  UpdateTenantWithMasterInput,
} from "./tenant.schema.js";

export class TenantController {
  async list(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await tenantService.listTenantsWithMasters();
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await tenantService.createTenantWithMaster(
        req.user!,
        req.body as CreateTenantWithMasterInput
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await tenantService.updateTenantWithMaster(
        req.params["id"] as string,
        req.user!,
        req.body as UpdateTenantWithMasterInput
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const tenantController = new TenantController();
