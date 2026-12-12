import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { productController } from "./product.controller.js";

const router = Router();

// All routes require authentication
router.use(authenticate);

// Product queries (FARM_USER, MASTER, SUPER_ADMIN)
router.get("/", productController.list);
router.get("/:id", productController.getById);

// Product mutations (Restricted to MASTER and SUPER_ADMIN)
router.post(
  "/",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  productController.create
);
router.put(
  "/:id",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  productController.update
);
router.delete(
  "/:id",
  requireRole(Role.MASTER, Role.SUPER_ADMIN),
  productController.delete
);

export const productRouter = router;
