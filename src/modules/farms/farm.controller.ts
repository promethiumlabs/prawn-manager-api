import type { Request, Response } from "express";
import { farmService } from "./farm.service.js";
import type { CreateFarmInput, UpdateFarmInput, ListFarmsQuery } from "./farm.schema.js";

export class FarmController {
  async create(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmService.createFarm(
        req.tenantId!,
        req.user!,
        req.body as CreateFarmInput
      );
      res.status(201).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 400 ? "Bad Request" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to create farm",
      });
    }
  }

  async list(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmService.listFarms(
        req.tenantId!,
        req.user!,
        req.query as unknown as ListFarmsQuery
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to list farms",
      });
    }
  }

  async getById(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmService.getFarmById(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to get farm",
      });
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmService.updateFarm(
        req.params["id"] as string,
        req.tenantId!,
        req.user!,
        req.body as UpdateFarmInput
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to update farm",
      });
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmService.deleteFarm(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to delete farm",
      });
    }
  }
}

export const farmController = new FarmController();
