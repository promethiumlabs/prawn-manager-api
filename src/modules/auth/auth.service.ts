import crypto from "node:crypto";
import argon2 from "argon2";
import { Role } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { env } from "../../config/env.js";
import {
  signAccessToken,
  generateRefreshToken,
  hashToken,
} from "./token.utils.js";
import {
  PLATFORM_TENANT_ID,
  type AuthenticatedUser,
  type LoginResponse,
  type RefreshResponse,
} from "./auth.types.js";
import type { LoginInput } from "./auth.schema.js";

export class AuthError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = "AUTH_ERROR"
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export class AuthService {
  /**
   * Secure user login verifying password, account status, and tenant status.
   */
  async login(input: LoginInput): Promise<LoginResponse> {
    const user = await prisma.user.findFirst({
      where: {
        username: input.username,
        deletedAt: null,
      },
      include: {
        tenant: true,
        farmer: true,
      },
    });

    if (!user) {
      throw new AuthError(401, "Invalid username or password", "INVALID_CREDENTIALS");
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, input.password);
    if (!isPasswordValid) {
      throw new AuthError(401, "Invalid username or password", "INVALID_CREDENTIALS");
    }

    if (!user.active) {
      throw new AuthError(403, "User account is inactive", "USER_INACTIVE");
    }

    if (!user.tenant.active) {
      throw new AuthError(403, "Tenant account is inactive", "TENANT_INACTIVE");
    }

    // 1. Issue JWT access token
    const accessToken = signAccessToken({
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role,
      tokenVersion: user.tokenVersion,
      isTenantOwner: user.isTenantOwner,
    });

    // 2. Generate and store cryptographically secure hashed refresh token
    const rawRefreshToken = generateRefreshToken();
    const tokenHash = hashToken(rawRefreshToken);
    const familyId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash,
        familyId,
        revoked: false,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        name: user.name,
        username: user.username,
        role: user.role,
        isTenantOwner: user.isTenantOwner,
        farmerId: user.farmer?.id ?? undefined,
      },
    };
  }

  /**
   * Refreshes access and refresh tokens with rotation and reuse detection.
   * Transaction-safe against concurrent replay and race conditions.
   */
  async refresh(rawToken: string): Promise<RefreshResponse> {
    const tokenHash = hashToken(rawToken);

    // 1. Look up token with user and tenant
    const storedToken = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            tenant: true,
          },
        },
      },
    });

    if (!storedToken) {
      throw new AuthError(401, "Invalid refresh token", "INVALID_REFRESH_TOKEN");
    }

    // 2. Reuse Detection: If already revoked, invalidate entire token family immediately in DB
    if (storedToken.revoked) {
      await prisma.refreshToken.updateMany({
        where: { familyId: storedToken.familyId },
        data: { revoked: true },
      });

      throw new AuthError(
        401,
        "Refresh token reuse detected; session terminated",
        "TOKEN_REUSE_DETECTED"
      );
    }

    // 3. Expiration Check: Persist revocation in DB and reject
    if (storedToken.expiresAt < new Date()) {
      await prisma.refreshToken.update({
        where: { id: storedToken.id },
        data: { revoked: true },
      });

      throw new AuthError(401, "Refresh token expired", "TOKEN_EXPIRED");
    }

    const user = storedToken.user;

    if (user.deletedAt !== null) {
      throw new AuthError(401, "User account no longer exists", "USER_NOT_FOUND");
    }

    if (!user.active) {
      throw new AuthError(403, "User account is inactive", "USER_INACTIVE");
    }

    if (!user.tenant.active) {
      throw new AuthError(403, "Tenant account is inactive", "TENANT_INACTIVE");
    }

    // 4. Token Rotation within transaction with optimistic concurrency check
    let reuseDetectedFamilyId: string | null = null;

    try {
      return await prisma.$transaction(async (tx) => {
        const updateResult = await tx.refreshToken.updateMany({
          where: {
            id: storedToken.id,
            revoked: false,
          },
          data: {
            revoked: true,
          },
        });

        if (updateResult.count === 0) {
          // Concurrent request already rotated this token -> mark family for revocation
          reuseDetectedFamilyId = storedToken.familyId;
          throw new AuthError(
            401,
            "Refresh token reuse detected; session terminated",
            "TOKEN_REUSE_DETECTED"
          );
        }

        // Issue new refresh token within the same family
        const newRawToken = generateRefreshToken();
        const newTokenHash = hashToken(newRawToken);
        const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

        await tx.refreshToken.create({
          data: {
            userId: user.id,
            tokenHash: newTokenHash,
            familyId: storedToken.familyId,
            revoked: false,
            expiresAt,
          },
        });

        // Issue new access token
        const accessToken = signAccessToken({
          sub: user.id,
          tenantId: user.tenantId,
          role: user.role,
          tokenVersion: user.tokenVersion,
          isTenantOwner: user.isTenantOwner,
        });

        return {
          accessToken,
          refreshToken: newRawToken,
        };
      });
    } catch (err) {
      if (reuseDetectedFamilyId) {
        // Guarantee family revocation commits to PostgreSQL outside the rolled-back transaction
        await prisma.refreshToken.updateMany({
          where: { familyId: reuseDetectedFamilyId },
          data: { revoked: true },
        });
      }
      throw err;
    }
  }

  /**
   * Revokes the provided refresh token in the database.
   */
  async logout(rawToken: string): Promise<{ message: string }> {
    const tokenHash = hashToken(rawToken);

    await prisma.refreshToken.updateMany({
      where: {
        tokenHash,
        revoked: false,
      },
      data: {
        revoked: true,
      },
    });

    return { message: "Logged out successfully" };
  }

  /**
   * Deactivates the Owner Master of a tenant transactionally:
   * - Protects the Platform Tenant from deactivation
   * - Strictly verifies actor role and tenant ownership against database records
   * - Rejects ordinary Masters and cross-tenant attempts
   * - Sets Tenant.active = false
   * - Increments Owner Master tokenVersion and sets active = false
   * - Increments tokenVersion for all users in the tenant
   * - Revokes all active refresh tokens for the tenant
   */
  async deactivateOwnerMaster(
    targetTenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ success: boolean; message: string }> {
    // 1. Guard against deactivating the Platform Tenant
    if (targetTenantId === PLATFORM_TENANT_ID) {
      throw new AuthError(400, "The platform tenant cannot be deactivated", "CANNOT_DEACTIVATE_PLATFORM");
    }

    // 2. Database verification of actor identity, role, and tenant ownership (do not rely on stale JWT claims)
    const dbActor = await prisma.user.findFirst({
      where: {
        id: actor.id,
        deletedAt: null,
      },
    });

    if (!dbActor || !dbActor.active) {
      throw new AuthError(401, "Actor account is not active or has been removed", "UNAUTHORIZED");
    }

    const isSuperAdmin = dbActor.role === Role.SUPER_ADMIN;

    if (!isSuperAdmin) {
      if (dbActor.role !== Role.MASTER || !dbActor.isTenantOwner) {
        throw new AuthError(
          403,
          "Only verified tenant owner masters can deactivate their tenant",
          "FORBIDDEN"
        );
      }

      if (dbActor.tenantId !== targetTenantId) {
        throw new AuthError(
          403,
          "Tenant owners can only deactivate their own tenant",
          "FORBIDDEN"
        );
      }
    }

    // 3. Verify target tenant exists in PostgreSQL
    const targetTenant = await prisma.tenant.findUnique({
      where: { id: targetTenantId },
    });

    if (!targetTenant) {
      throw new AuthError(404, "Target tenant not found", "TENANT_NOT_FOUND");
    }

    // 4. Transactional atomicity
    return prisma.$transaction(async (tx) => {
      const owner = await tx.user.findFirst({
        where: {
          tenantId: targetTenantId,
          isTenantOwner: true,
          deletedAt: null,
        },
      });

      if (!owner) {
        throw new AuthError(404, "Owner master not found for tenant", "OWNER_NOT_FOUND");
      }

      // 1. Deactivate tenant
      await tx.tenant.update({
        where: { id: targetTenantId },
        data: { active: false },
      });

      // 2. Deactivate owner master
      await tx.user.update({
        where: { id: owner.id },
        data: {
          active: false,
          tokenVersion: { increment: 1 },
        },
      });

      // 3. Invalidate all access tokens for all users in the tenant
      await tx.user.updateMany({
        where: { tenantId: targetTenantId },
        data: {
          tokenVersion: { increment: 1 },
        },
      });

      // 4. Revoke all refresh tokens for all users in this tenant
      await tx.refreshToken.updateMany({
        where: {
          user: {
            tenantId: targetTenantId,
          },
          revoked: false,
        },
        data: {
          revoked: true,
        },
      });

      return {
        success: true,
        message: "Tenant and owner master deactivated successfully",
      };
    });
  }
}

export const authService = new AuthService();
