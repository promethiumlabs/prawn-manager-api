import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { getPanchangHandler } from "./panchang.controller.js";

export const panchangRouter = Router();

panchangRouter.use(authenticate);

// GET /api/v1/panchang?date=YYYY-MM-DD and GET /api/v1/panchang/:date
panchangRouter.get("/", getPanchangHandler);
panchangRouter.get("/:date", getPanchangHandler);
