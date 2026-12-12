import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { inventoryController } from "./inventory.controller.js";

const router = Router();

// All routes require authentication
router.use(authenticate);

// Inventory queries:
// Summary and balance audit
router.get("/summary", inventoryController.getSummary);
router.get("/verify/:productId", inventoryController.verifyBalance);

// Stock movements list (FARM_USER scoped to their own farmerId; MASTER and SUPER_ADMIN see all)
router.get("/movements", inventoryController.listMovements);

// Stock movement mutation (Receive/Supply) - Restricted to MASTER and SUPER_ADMIN
router.post(
  "/movements",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  inventoryController.recordMovement
);

router.put(
  "/movements/:id",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  inventoryController.updateMovement
);

export const inventoryRouter = router;
