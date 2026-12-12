import { Router } from "express";
import { contextController } from "./context.controller.js";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { validateBody, validateQuery } from "../../middlewares/validate.middleware.js";
import { updateSelectionSchema, getSelectionQuerySchema } from "./context.schema.js";

export const contextRouter = Router();

contextRouter.use(authenticate);

contextRouter.get(
  "/selection",
  validateQuery(getSelectionQuerySchema),
  contextController.getSelection.bind(contextController)
);

contextRouter.put(
  "/selection",
  validateBody(updateSelectionSchema),
  contextController.updateSelection.bind(contextController)
);
