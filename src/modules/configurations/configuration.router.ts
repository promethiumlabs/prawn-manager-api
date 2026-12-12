import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { configurationController } from "./configuration.controller.js";

const router = Router();

// All routes require authentication
router.use(authenticate);

// Operational resolution route (FARM_USER, MASTER, SUPER_ADMIN)
router.get("/applicable", configurationController.getApplicable);

// Reading configurations
router.get("/", configurationController.list);
router.get("/:id", configurationController.getById);

// Assignments management (Read: all; Create/Delete: MASTER, SUPER_ADMIN)
router.get("/:id/assignments", configurationController.listAssignments);
router.post(
  "/:id/assignments",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  configurationController.createAssignment
);
router.delete(
  "/:id/assignments/:assignmentId",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  configurationController.deleteAssignment
);

// Configuration management mutations (Restricted to MASTER and SUPER_ADMIN)
router.post(
  "/",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  configurationController.create
);
router.put(
  "/:id",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  configurationController.update
);
router.delete(
  "/:id",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  configurationController.delete
);

export const configurationRouter = router;
