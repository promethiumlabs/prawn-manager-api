import type { Request, Response, NextFunction } from "express";
import { samplingService } from "./sampling.service.js";
import {
  createSamplingRecordSchema,
  updateSamplingRecordSchema,
  listSamplingRecordsQuerySchema,
} from "./sampling.schema.js";

export class SamplingController {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = createSamplingRecordSchema.parse(req.body);

      const result = await samplingService.createSamplingRecord(tenantId, user, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;
      const input = updateSamplingRecordSchema.parse(req.body);

      const result = await samplingService.updateSamplingRecord(id, tenantId, user, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listSamplingRecordsQuerySchema.parse(req.query);

      const result = await samplingService.listSamplingRecords(tenantId, user, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;

      const result = await samplingService.getSamplingRecordById(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const samplingController = new SamplingController();
