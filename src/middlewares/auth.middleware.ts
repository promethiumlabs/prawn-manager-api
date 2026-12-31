import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../modules/auth/token.utils.js";
import { prisma } from "../database/prisma.js";

/**
 * Authentication middleware that verifies JWT access token signature,
 * checks token version against the database, and validates account & tenant active status.
 */
export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  res.set("Cache-Control", "private, no-store");
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Unauthorized",
      message: "Authorization header with Bearer token is required",
    });
    return;
  }

  const token = authHeader.substring(7).trim();
  if (!token) {
    res.status(401).json({
      error: "Unauthorized",
      message: "Access token is missing",
    });
    return;
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err: any) {
    if (err?.name === "TokenExpiredError") {
      res.status(401).json({
        error: "Unauthorized",
        message: "Access token has expired",
      });
      return;
    }
    res.status(401).json({
      error: "Unauthorized",
      message: "Invalid access token",
    });
    return;
  }

  try {
    const user = await prisma.user.findFirst({
      where: {
        id: payload.sub,
        tenantId: payload.tenantId,
        deletedAt: null,
      },
      include: {
        tenant: true,
        farmer: true,
      },
    });

    if (!user) {
      res.status(401).json({
        error: "Unauthorized",
        message: "User account not found or access revoked",
      });
      return;
    }

    // Token Version Verification (Immediate revocation on logout/password reset/deactivation)
    if (user.tokenVersion !== payload.tokenVersion) {
      res.status(401).json({
        error: "Unauthorized",
        message: "Session has been invalidated; please log in again",
      });
      return;
    }

    // Account Active Check
    if (!user.active) {
      res.status(403).json({
        error: "Forbidden",
        message: "User account is inactive",
      });
      return;
    }

    // Tenant Active Check
    if (!user.tenant.active) {
      res.status(403).json({
        error: "Forbidden",
        message: "Tenant account is inactive",
      });
      return;
    }

    // Establish trusted server-side request context strictly from verified database records
    req.user = {
      id: user.id,
      tenantId: user.tenantId,
      role: user.role,
      name: user.name,
      username: user.username,
      active: user.active,
      isTenantOwner: user.isTenantOwner,
      tokenVersion: user.tokenVersion,
      farmerId: user.farmer?.id ?? undefined,
    };
    req.tenantId = user.tenantId;

    next();
  } catch (error) {
    console.error("Authentication middleware error:", error);
    res.status(500).json({
      error: "Internal Server Error",
      message: "Failed to authenticate request",
    });
  }
}
