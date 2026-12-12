import type { Request, Response, NextFunction } from "express";
import { Role } from "@prisma/client";

/**
 * Role-based authorization middleware.
 * Fails closed if the authenticated context is missing or user role is not permitted.
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required before role check",
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: "Forbidden",
        message: "Insufficient permissions for this resource",
      });
      return;
    }

    next();
  };
}
