import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { samplingController } from "./sampling.controller.js";

const router = Router();

// All sampling routes require authentication
router.use(authenticate);

// Queries: Read sampling records
router.get("/", samplingController.list);
router.get("/:id", samplingController.getById);

// Mutations: Create & Update sampling record
// Accessible to FARM_USER (for their own ponds), MASTER, and SUPER_ADMIN
router.post("/", samplingController.create);
router.put("/:id", samplingController.update);
router.patch("/:id", samplingController.update);

export const samplingRouter = router;
