import express, { type Express, type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";
import cors from "cors";
import { env } from "./config/env.js";
import { checkDatabaseConnection } from "./database/prisma.js";
import { authRouter } from "./modules/auth/auth.router.js";
import { farmerRouter } from "./modules/farmers/farmer.router.js";
import { farmRouter } from "./modules/farms/farm.router.js";
import { pondRouter } from "./modules/ponds/pond.router.js";
import { contextRouter } from "./modules/context/context.router.js";
import { configurationRouter } from "./modules/configurations/configuration.router.js";
import { productRouter } from "./modules/products/product.router.js";
import { inventoryRouter } from "./modules/inventory/inventory.router.js";
import { feedRouter } from "./modules/feed/feed.router.js";
import { trayRouter } from "./modules/tray/tray.router.js";
import { samplingRouter } from "./modules/sampling/sampling.router.js";
import { tenantRouter } from "./modules/tenants/tenant.router.js";
import { panchangRouter } from "./modules/panchang/panchang.router.js";
import { expenditureRouter } from "./modules/expenditure/expenditure.router.js";
import { testRouter } from "./modules/test/test.router.js";

export function createApp(): Express {
  const app = express();

  // Basic security and parsing middlewares
  app.use(helmet());

  const corsOrigins = env.CORS_ORIGIN === "*"
    ? "*"
    : Array.from(
        new Set([
          ...env.CORS_ORIGIN.split(",").map((o) => o.trim()),
          ...(env.NODE_ENV === "development" ? ["http://localhost:8080", "http://127.0.0.1:8080"] : []),
        ])
      );

  app.use(
    cors({
      origin: corsOrigins,
      credentials: true,
    })
  );

  app.use(express.json());

  // Health check handler
  const handleHealth = async (_req: Request, res: Response) => {
    const isDbConnected = await checkDatabaseConnection();
    const statusCode = isDbConnected ? 200 : 503;

    res.status(statusCode).json({
      status: isDbConnected ? "ok" : "degraded",
      database: isDbConnected ? "connected" : "disconnected",
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      version: "1.0.0",
    });
  };

  // Health check endpoints
  app.get("/health", handleHealth);
  app.get("/api/v1/health", handleHealth);

  // Core API routes
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/tenants", tenantRouter);
  app.use("/api/v1/farmers", farmerRouter);
  app.use("/api/v1/farms", farmRouter);
  app.use("/api/v1/ponds", pondRouter);
  app.use("/api/v1/context", contextRouter);
  app.use("/api/v1/configurations", configurationRouter);
  app.use("/api/v1/products", productRouter);
  app.use("/api/v1/inventory", inventoryRouter);
  app.use("/api/v1/feed", feedRouter);
  app.use("/api/v1/tray", trayRouter);
  app.use("/api/v1/sampling", samplingRouter);
  app.use("/api/v1/panchang", panchangRouter);
  app.use("/api/v1/expenditure", expenditureRouter);

  // Minimal test routes for authorization & tenant context (non-production only)
  if (env.NODE_ENV !== "production") {
    app.use("/api/v1/test", testRouter);
  }

  // 404 handler
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: "Not Found",
      message: "The requested route does not exist",
    });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const isZodError = (err as any)?.name === "ZodError" || (err as any)?.issues !== undefined;
    const statusCode = isZodError ? 400 : (err as any)?.statusCode || 500;
    const errorName =
      statusCode === 400
        ? "Bad Request"
        : statusCode === 401
          ? "Unauthorized"
          : statusCode === 403
            ? "Forbidden"
            : statusCode === 404
              ? "Not Found"
              : statusCode === 409
                ? "Conflict"
                : "Internal Server Error";

    if (statusCode === 500) {
      console.error("Unhandled error:", err);
    }

    const message = isZodError
      ? (err as any).issues?.map((i: any) => i.message).join(", ") || "Validation error"
      : statusCode >= 500 && env.NODE_ENV === "production"
        ? "An unexpected error occurred"
        : (err as any)?.message || String(err);

    res.status(statusCode).json({
      error: errorName,
      message,
    });
  });

  return app;
}

export const app = createApp();
