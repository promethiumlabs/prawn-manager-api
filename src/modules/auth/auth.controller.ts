import type { Request, Response } from "express";
import { authService, AuthError } from "./auth.service.js";
import type { LoginInput, RefreshInput, LogoutInput, DeactivateOwnerInput } from "./auth.schema.js";

export class AuthController {
  async login(req: Request, res: Response): Promise<void> {
    try {
      const result = await authService.login(req.body as LoginInput);
      res.status(200).json(result);
    } catch (err: any) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({
          error: err.statusCode === 403 ? "Forbidden" : "Unauthorized",
          message: err.message,
        });
        return;
      }
      console.error("Auth login error:", err);
      res.status(500).json({ error: "Internal Server Error", message: "Login failed" });
    }
  }

  async refresh(req: Request, res: Response): Promise<void> {
    try {
      const { refreshToken } = req.body as RefreshInput;
      const result = await authService.refresh(refreshToken);
      res.status(200).json(result);
    } catch (err: any) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({
          error: err.statusCode === 403 ? "Forbidden" : "Unauthorized",
          message: err.message,
        });
        return;
      }
      console.error("Auth refresh error:", err);
      res.status(500).json({ error: "Internal Server Error", message: "Token refresh failed" });
    }
  }

  async logout(req: Request, res: Response): Promise<void> {
    try {
      const { refreshToken } = req.body as LogoutInput;
      const result = await authService.logout(refreshToken);
      res.status(200).json(result);
    } catch (err: any) {
      console.error("Auth logout error:", err);
      res.status(500).json({ error: "Internal Server Error", message: "Logout failed" });
    }
  }

  async me(req: Request, res: Response): Promise<void> {
    res.status(200).json({ user: req.user });
  }

  async deactivateOwner(req: Request, res: Response): Promise<void> {
    try {
      const { tenantId } = req.body as DeactivateOwnerInput;
      const actor = req.user!;
      const result = await authService.deactivateOwnerMaster(tenantId, actor);
      res.status(200).json(result);
    } catch (err: any) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({
          error:
            err.statusCode === 400
              ? "Bad Request"
              : err.statusCode === 404
              ? "Not Found"
              : err.statusCode === 403
              ? "Forbidden"
              : "Unauthorized",
          message: err.message,
        });
        return;
      }
      console.error("Auth deactivateOwner error:", err);
      res.status(500).json({ error: "Internal Server Error", message: "Deactivation failed" });
    }
  }
}

export const authController = new AuthController();
