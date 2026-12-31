import type { Request, Response, NextFunction } from "express";
import { configurationService } from "./configuration.service.js";
import {
  createConfigurationSchema,
  updateConfigurationSchema,
  listConfigurationsQuerySchema,
  createAssignmentSchema,
  applicableConfigurationsQuerySchema,
} from "./configuration.schema.js";

export class ConfigurationController {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = createConfigurationSchema.parse(req.body);

      const result = await configurationService.createConfiguration(tenantId, user, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listConfigurationsQuerySchema.parse(req.query);

      const result = await configurationService.listConfigurations(tenantId, query);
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

      const result = await configurationService.getConfigurationById(id, tenantId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;
      const input = updateConfigurationSchema.parse(req.body);

      const result = await configurationService.updateConfiguration(id, tenantId, user, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;

      const result = await configurationService.deleteConfiguration(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async createAssignment(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;
      const input = createAssignmentSchema.parse(req.body);

      const result = await configurationService.createAssignment(id, tenantId, user, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async listAssignments(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;

      const result = await configurationService.listAssignments(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async deleteAssignment(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;
      const assignmentId = req.params["assignmentId"] as string;

      const result = await configurationService.deleteAssignment(id, assignmentId, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getApplicable(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = applicableConfigurationsQuerySchema.parse(req.query);

      const result = await configurationService.getApplicableConfigurations(tenantId, user, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const configurationController = new ConfigurationController();
