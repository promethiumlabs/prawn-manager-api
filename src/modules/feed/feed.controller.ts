import type { Request, Response, NextFunction } from "express";
import { feedService } from "./feed.service.js";
import {
  saveFeedRecordSchema,
  listFeedRecordsQuerySchema,
} from "./feed.schema.js";

export class FeedController {
  async save(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = saveFeedRecordSchema.parse(req.body);

      const result = await feedService.saveFeedRecord(tenantId, user, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listFeedRecordsQuerySchema.parse(req.query);

      const result = await feedService.listFeedRecords(tenantId, user, query);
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

      const result = await feedService.getFeedRecordById(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const feedController = new FeedController();
