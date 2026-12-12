import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody, validateQuery } from "../../middlewares/validate.middleware.js";
import { farmController } from "./farm.controller.js";
import { createFarmSchema, updateFarmSchema, listFarmsQuerySchema } from "./farm.schema.js";

export const farmRouter = Router();

farmRouter.use(authenticate);

// List farms (all authenticated roles can read farms; FARM_USER is scoped to own farms)
farmRouter.get("/", validateQuery(listFarmsQuerySchema), farmController.list);

// Get farm by ID
farmRouter.get("/:id", farmController.getById);

// Structural Farm mutations restricted to SUPER_ADMIN and MASTER
farmRouter.post(
  "/",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(createFarmSchema),
  farmController.create
);

farmRouter.put(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updateFarmSchema),
  farmController.update
);

farmRouter.patch(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updateFarmSchema),
  farmController.update
);

farmRouter.delete(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  farmController.delete
);
