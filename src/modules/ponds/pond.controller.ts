import type { Request, Response } from "express";
import { pondService } from "./pond.service.js";
import type { CreatePondInput, UpdatePondInput, ListPondsQuery } from "./pond.schema.js";

export class PondController {
  async create(req: Request, res: Response): Promise<void> {
    try {
      const result = await pondService.createPond(
        req.tenantId!,
        req.user!,
        req.body as CreatePondInput
      );
      res.status(201).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 400 ? "Bad Request" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to create pond",
      });
    }
  }

  async list(req: Request, res: Response): Promise<void> {
    try {
      const result = await pondService.listPonds(
        req.tenantId!,
        req.user!,
        req.query as unknown as ListPondsQuery
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to list ponds",
      });
    }
  }

  async getById(req: Request, res: Response): Promise<void> {
    try {
      const result = await pondService.getPondById(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to get pond",
      });
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const result = await pondService.updatePond(
        req.params["id"] as string,
        req.tenantId!,
        req.user!,
        req.body as UpdatePondInput
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to update pond",
      });
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    try {
      const result = await pondService.deletePond(
        req.params["id"] as string,
        req.tenantId!,
        req.user!
      );
      res.status(200).json(result);
    } catch (err: any) {
      const status = err.statusCode || 500;
      res.status(status).json({
        error: status === 404 ? "Not Found" : status === 403 ? "Forbidden" : "Internal Server Error",
        message: err.message || "Failed to delete pond",
      });
    }
  }
}

export const pondController = new PondController();
