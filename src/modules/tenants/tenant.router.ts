import { Router } from "express";
import { Role } from "@prisma/client";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { tenantController } from "./tenant.controller.js";
import {
  createTenantWithMasterSchema,
  updateTenantWithMasterSchema,
} from "./tenant.schema.js";

export const tenantRouter = Router();

tenantRouter.use(authenticate);
tenantRouter.use(requireRole(Role.SUPER_ADMIN));

tenantRouter.get("/", tenantController.list);
tenantRouter.post("/", validateBody(createTenantWithMasterSchema), tenantController.create);
tenantRouter.patch("/:id", validateBody(updateTenantWithMasterSchema), tenantController.update);
tenantRouter.put("/:id", validateBody(updateTenantWithMasterSchema), tenantController.update);
