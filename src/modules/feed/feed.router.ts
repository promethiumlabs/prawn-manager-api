import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { feedController } from "./feed.controller.js";

const router = Router();

// All feed routes require authentication
router.use(authenticate);

// Queries: Read feed records
router.get("/", feedController.list);
router.get("/:id", feedController.getById);

// Mutations: Save (create / upsert) feed record
// Accessible to FARM_USER (for their own ponds), MASTER, and SUPER_ADMIN
router.post("/", feedController.save);
router.put("/", feedController.save);

export const feedRouter = router;
