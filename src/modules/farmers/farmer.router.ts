import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody, validateQuery } from "../../middlewares/validate.middleware.js";
import { farmerController } from "./farmer.controller.js";
import { createFarmerSchema, updateFarmerSchema, listFarmersQuerySchema } from "./farmer.schema.js";

export const farmerRouter = Router();

// All farmer routes require valid authentication
farmerRouter.use(authenticate);

// List farmers (FARM_USER sees self, MASTER/SUPER_ADMIN sees tenant list)
farmerRouter.get("/", validateQuery(listFarmersQuerySchema), farmerController.list);

// Get farmer details by ID
farmerRouter.get("/:id", farmerController.getById);

// Create farmer (SUPER_ADMIN or MASTER only)
farmerRouter.post(
  "/",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(createFarmerSchema),
  farmerController.create
);

// Update farmer (SUPER_ADMIN or MASTER only)
farmerRouter.put(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updateFarmerSchema),
  farmerController.update
);
farmerRouter.patch(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updateFarmerSchema),
  farmerController.update
);

// Delete farmer (SUPER_ADMIN or MASTER only)
farmerRouter.delete(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  farmerController.delete
);

// Restore farmer (SUPER_ADMIN or MASTER only)
farmerRouter.post(
  "/:id/restore",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  farmerController.restore
);
