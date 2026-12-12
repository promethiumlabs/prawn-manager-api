import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody, validateQuery } from "../../middlewares/validate.middleware.js";
import { pondController } from "./pond.controller.js";
import { createPondSchema, updatePondSchema, listPondsQuerySchema } from "./pond.schema.js";

export const pondRouter = Router();

pondRouter.use(authenticate);

// List ponds (all authenticated roles can read ponds; FARM_USER is scoped to own ponds)
pondRouter.get("/", validateQuery(listPondsQuerySchema), pondController.list);

// Get pond by ID
pondRouter.get("/:id", pondController.getById);

// Structural Pond mutations restricted to SUPER_ADMIN and MASTER
pondRouter.post(
  "/",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(createPondSchema),
  pondController.create
);

pondRouter.put(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updatePondSchema),
  pondController.update
);

pondRouter.patch(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(updatePondSchema),
  pondController.update
);

pondRouter.delete(
  "/:id",
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  pondController.delete
);
