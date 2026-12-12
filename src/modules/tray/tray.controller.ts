import type { Request, Response, NextFunction } from "express";
import { trayService } from "./tray.service.js";
import {
  saveTrayRecordSchema,
  listTrayRecordsQuerySchema,
} from "./tray.schema.js";

export class TrayController {
  async save(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = saveTrayRecordSchema.parse(req.body);

      const result = await trayService.saveTrayRecord(tenantId, user, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listTrayRecordsQuerySchema.parse(req.query);

      const result = await trayService.listTrayRecords(tenantId, user, query);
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

      const result = await trayService.getTrayRecordById(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const trayController = new TrayController();
