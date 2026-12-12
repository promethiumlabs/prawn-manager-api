import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { inventoryService } from "./inventory.service.js";
import {
  createStockMovementSchema,
  listStockMovementsQuerySchema,
} from "./inventory.schema.js";

const updateMovementSchema = z.object({
  quantity: z.coerce.number().min(0, "Quantity must be non-negative"),
});

export class InventoryController {
  async recordMovement(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = createStockMovementSchema.parse(req.body);

      const result = await inventoryService.recordMovement(tenantId, user, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async updateMovement(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const movementId = String(req.params["id"] ?? "");
      const { quantity } = updateMovementSchema.parse(req.body);

      const result = await inventoryService.updateSupplyMovement(tenantId, user, movementId, quantity);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async listMovements(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listStockMovementsQuerySchema.parse(req.query);

      const result = await inventoryService.listMovements(tenantId, user, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;

      const result = await inventoryService.getInventorySummary(tenantId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async verifyBalance(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const productId = req.params["productId"] as string;

      const result = await inventoryService.verifyProductBalance(productId, tenantId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const inventoryController = new InventoryController();
