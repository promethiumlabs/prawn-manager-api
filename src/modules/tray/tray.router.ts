import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware.js";
import { trayController } from "./tray.controller.js";

const router = Router();

// All tray routes require authentication
router.use(authenticate);

// Queries: Read tray records
router.get("/", trayController.list);
router.get("/:id", trayController.getById);

// Mutations: Save (create / upsert) tray record
// Accessible to FARM_USER (for their own ponds), MASTER, and SUPER_ADMIN
router.post("/", trayController.save);
router.put("/", trayController.save);

export const trayRouter = router;
