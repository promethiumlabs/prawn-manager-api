import { Router } from "express";
import { Role } from "@prisma/client";
import { authController } from "./auth.controller.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { authRateLimiter } from "../../middlewares/rate-limit.middleware.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import {
  loginSchema,
  refreshSchema,
  logoutSchema,
  deactivateOwnerSchema,
} from "./auth.schema.js";

export const authRouter = Router();

authRouter.post(
  "/login",
  authRateLimiter,
  validateBody(loginSchema),
  authController.login
);

authRouter.post(
  "/refresh",
  authRateLimiter,
  validateBody(refreshSchema),
  authController.refresh
);

authRouter.post(
  "/logout",
  validateBody(logoutSchema),
  authController.logout
);

authRouter.get(
  "/me",
  authenticate,
  authController.me
);

authRouter.post(
  "/owner/deactivate",
  authenticate,
  requireRole(Role.SUPER_ADMIN, Role.MASTER),
  validateBody(deactivateOwnerSchema),
  authController.deactivateOwner
);
