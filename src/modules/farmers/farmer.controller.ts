import type { Request, Response } from "express";
import { farmerService } from "./farmer.service.js";
import type { CreateFarmerInput, UpdateFarmerInput, ListFarmersQuery } from "./farmer.schema.js";

export class FarmerController {
  async create(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.createFarmer(
        req.tenantId!,
        req.user!,
        req.body as CreateFarmerInput
      );
      res.status(201).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 409 ? "Conflict" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to create farmer",
      });
    }
  }

  async list(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.listFarmers(
        req.tenantId!,
        req.user!,
        req.query as unknown as ListFarmersQuery
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to list farmers",
      });
    }
  }

  async getById(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.getFarmerById(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to get farmer",
      });
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.updateFarmer(
        req.params["id"] as string,
        req.tenantId!,
        req.user!,
        req.body as UpdateFarmerInput
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to update farmer",
      });
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.deleteFarmer(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to delete farmer",
      });
    }
  }

  async restore(req: Request, res: Response): Promise<void> {
    try {
      const result = await farmerService.restoreFarmer(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to restore farmer",
      });
    }
  }
}

export const farmerController = new FarmerController();
