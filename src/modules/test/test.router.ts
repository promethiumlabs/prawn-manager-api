import { Router, type Request, type Response } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";

/**
 * Minimal protected routes specifically for testing authentication and role authorization.
 * Only loaded in non-production environments.
 */
export const testRouter = Router();

testRouter.get(
  "/super-admin",
  authenticate,
  requireRole(Role.SUPER_ADMIN),
  (req: Request, res: Response) => {
    res.status(200).json({
      message: "Access granted for SUPER_ADMIN",
      user: req.user,
    });
  }
);

testRouter.get(
  "/master",
  authenticate,
  requireRole(Role.MASTER),
  (req: Request, res: Response) => {
    res.status(200).json({
      message: "Access granted for MASTER",
      user: req.user,
    });
  }
);

testRouter.get(
  "/farm-user",
  authenticate,
  requireRole(Role.FARM_USER),
  (req: Request, res: Response) => {
    res.status(200).json({
      message: "Access granted for FARM_USER",
      user: req.user,
    });
  }
);

testRouter.get(
  "/tenant-context",
  authenticate,
  (req: Request, res: Response) => {
    res.status(200).json({
      tenantId: req.tenantId,
      userTenantId: req.user?.tenantId,
      userId: req.user?.id,
    });
  }
);
