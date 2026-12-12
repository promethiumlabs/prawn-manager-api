import argon2 from "argon2";
import { Role, AuditAction } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { CreateFarmerInput, UpdateFarmerInput, ListFarmersQuery } from "./farmer.schema.js";
import type { FarmerDTO } from "./farmer.types.js";

export class FarmerService {
  /**
   * Creates a new farmer with an associated FARM_USER user account.
   */
  async createFarmer(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateFarmerInput
  ): Promise<FarmerDTO> {
    // Only SUPER_ADMIN and MASTER can create farmers
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users cannot create other farmers", code: "FORBIDDEN" };
    }

    // Check username availability
    const existingUser = await prisma.user.findUnique({
      where: { username: input.username },
    });
    if (existingUser) {
      throw { statusCode: 409, message: "Username is already in use", code: "USERNAME_TAKEN" };
    }

    const passwordHash = await argon2.hash(input.password);

    return prisma.$transaction(async (tx) => {
      // 1. Create User
      const user = await tx.user.create({
        data: {
          tenantId,
          role: Role.FARM_USER,
          name: input.name,
          username: input.username,
          passwordHash,
          active: input.active,
          isTenantOwner: false,
        },
      });

      // 2. Create Farmer record
      const farmer = await tx.farmer.create({
        data: {
          userId: user.id,
          tenantId,
        },
      });

      // 3. Create initial FarmerSelection
      await tx.farmerSelection.create({
        data: {
          farmerId: farmer.id,
          lastDate: new Date(),
        },
      });

      // 4. Audit Log
      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farmer",
        entityId: farmer.id,
        action: AuditAction.CREATE,
        after: {
          id: farmer.id,
          userId: user.id,
          name: user.name,
          username: user.username,
          active: user.active,
        },
      });

      return {
        id: farmer.id,
        userId: user.id,
        tenantId: farmer.tenantId,
        name: user.name,
        username: user.username,
        active: user.active,
        created: user.created.toISOString(),
        farmsCount: 0,
      };
    });
  }

  /**
   * Lists farmers in the tenant.
   * If FARM_USER, returns strictly their own farmer record.
   */
  async listFarmers(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListFarmersQuery
  ): Promise<{ data: FarmerDTO[]; total: number; page: number; limit: number }> {
    const isFarmUser = actor.role === Role.FARM_USER;

    const where: any = {
      tenantId,
      deletedAt: null,
      user: { deletedAt: null },
    };

    if (isFarmUser) {
      where.userId = actor.id;
    } else {
      if (query.active !== undefined) {
        where.user = { ...where.user, active: query.active === "true" };
      }
      if (query.search) {
        where.user = {
          ...where.user,
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { username: { contains: query.search, mode: "insensitive" } },
          ],
        };
      }
    }

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.max(1, Number(query?.limit) || 50);
    const skip = (page - 1) * limit;
    const [farmers, total] = await Promise.all([
      prisma.farmer.findMany({
        where,
        include: {
          user: true,
          _count: {
            select: { farms: { where: { deletedAt: null } } },
          },
        },
        skip,
        take: limit,
        orderBy: { user: { name: "asc" } },
      }),
      prisma.farmer.count({ where }),
    ]);

    const data: FarmerDTO[] = farmers.map((f) => ({
      id: f.id,
      userId: f.userId,
      tenantId: f.tenantId,
      name: f.user.name,
      username: f.user.username,
      active: f.user.active,
      created: f.user.created.toISOString(),
      farmsCount: f._count.farms,
    }));

    return { data, total, page, limit };
  }

  /**
   * Gets single farmer details with farms and ponds hierarchy.
   */
  async getFarmerById(
    farmerId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<FarmerDTO> {
    const farmer = await prisma.farmer.findFirst({
      where: {
        id: farmerId,
        deletedAt: null,
      },
      include: {
        user: true,
        farms: {
          where: { deletedAt: null },
          include: {
            ponds: {
              where: { deletedAt: null },
              orderBy: { number: "asc" },
            },
          },
          orderBy: { name: "asc" },
        },
      },
    });

    if (!farmer || farmer.user.deletedAt !== null) {
      throw { statusCode: 404, message: "Farmer not found", code: "NOT_FOUND" };
    }

    // Tenant check
    if (actor.role !== Role.SUPER_ADMIN && farmer.tenantId !== tenantId) {
      throw { statusCode: 403, message: "Access denied to farmer from another tenant", code: "FORBIDDEN" };
    }

    // Farmer user access check: FARM_USER cannot access another farmer's details
    if (actor.role === Role.FARM_USER && farmer.userId !== actor.id) {
      throw { statusCode: 403, message: "Access denied to another farmer's profile", code: "FORBIDDEN" };
    }

    return {
      id: farmer.id,
      userId: farmer.userId,
      tenantId: farmer.tenantId,
      name: farmer.user.name,
      username: farmer.user.username,
      active: farmer.user.active,
      created: farmer.user.created.toISOString(),
      farmsCount: farmer.farms.length,
      farms: farmer.farms.map((f) => ({
        id: f.id,
        name: f.name,
        location: f.location,
        owner: f.owner,
        ponds: f.ponds.map((p) => ({
          id: p.id,
          number: p.number,
          wsa: Number(p.wsa),
          stocking: p.stocking,
          density: Number(p.density),
          stockingDate: p.stockingDate.toISOString().slice(0, 10),
          waterSource: p.waterSource,
          waterOther: p.waterOther,
          salinity: p.salinity,
          soil: p.soil,
          soilOther: p.soilOther,
          preparation: p.preparation,
          waterPreparation: p.waterPreparation,
        })),
      })),
    };
  }

  /**
   * Updates farmer details (name, active status, or password).
   */
  async updateFarmer(
    farmerId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateFarmerInput
  ): Promise<FarmerDTO> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users cannot update farmer accounts", code: "FORBIDDEN" };
    }

    const farmer = await prisma.farmer.findFirst({
      where: { id: farmerId, tenantId, deletedAt: null },
      include: { user: true },
    });

    if (!farmer || farmer.user.deletedAt !== null) {
      throw { statusCode: 404, message: "Farmer not found", code: "NOT_FOUND" };
    }

    const beforeState = {
      name: farmer.user.name,
      active: farmer.user.active,
    };

    const updateUserData: any = {};
    if (input.name !== undefined) updateUserData.name = input.name;
    if (input.active !== undefined) updateUserData.active = input.active;
    if (input.password !== undefined) {
      updateUserData.passwordHash = await argon2.hash(input.password);
      updateUserData.tokenVersion = { increment: 1 };
    }

    return prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: farmer.userId },
        data: updateUserData,
      });

      if (input.active === false) {
        // Revoke active refresh tokens
        await tx.refreshToken.updateMany({
          where: { userId: farmer.userId, revoked: false },
          data: { revoked: true },
        });
      }

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farmer",
        entityId: farmer.id,
        action: AuditAction.UPDATE,
        before: beforeState,
        after: {
          name: updatedUser.name,
          active: updatedUser.active,
        },
      });

      return {
        id: farmer.id,
        userId: updatedUser.id,
        tenantId: farmer.tenantId,
        name: updatedUser.name,
        username: updatedUser.username,
        active: updatedUser.active,
        created: updatedUser.created.toISOString(),
      };
    });
  }

  /**
   * Soft deletes a farmer and their user account.
   */
  async deleteFarmer(
    farmerId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users cannot delete farmer accounts", code: "FORBIDDEN" };
    }

    const farmer = await prisma.farmer.findFirst({
      where: { id: farmerId, tenantId, deletedAt: null },
      include: { user: true },
    });

    if (!farmer) {
      throw { statusCode: 404, message: "Farmer not found", code: "NOT_FOUND" };
    }

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      // 1. Mark Farmer deleted
      await tx.farmer.update({
        where: { id: farmerId },
        data: { deletedAt: now },
      });

      // 2. Mark User deleted and invalidate tokens (preserves user.active state)
      await tx.user.update({
        where: { id: farmer.userId },
        data: {
          deletedAt: now,
          tokenVersion: { increment: 1 },
        },
      });

      // 3. Soft-delete farmer's farms and ponds, and delete operational records & assignments
      await tx.feedRecord.deleteMany({ where: { farmerId, tenantId } });
      await tx.trayRecord.deleteMany({ where: { farmerId, tenantId } });
      await tx.samplingRecord.deleteMany({ where: { farmerId, tenantId } });
      await tx.configurationAssignment.deleteMany({ where: { farmerId, tenantId } });
      await tx.farmerSelection.deleteMany({ where: { farmerId } });
      await tx.pond.updateMany({
        where: { farmerId, tenantId, deletedAt: null },
        data: { deletedAt: now },
      });
      await tx.farm.updateMany({
        where: { farmerId, tenantId, deletedAt: null },
        data: { deletedAt: now },
      });

      // 4. Revoke all refresh tokens
      await tx.refreshToken.updateMany({
        where: { userId: farmer.userId, revoked: false },
        data: { revoked: true },
      });

      // 5. Record audit log
      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farmer",
        entityId: farmerId,
        action: AuditAction.DELETE,
        before: { id: farmer.id, name: farmer.user.name, username: farmer.user.username },
      });
    });

    return { message: "Farmer deleted successfully" };
  }

  /**
   * Restores a soft-deleted farmer.
   */
  async restoreFarmer(
    farmerId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users cannot restore farmer accounts", code: "FORBIDDEN" };
    }

    const farmer = await prisma.farmer.findFirst({
      where: { id: farmerId, tenantId },
      include: { user: true },
    });

    if (!farmer || farmer.deletedAt === null) {
      throw { statusCode: 404, message: "Deleted farmer not found", code: "NOT_FOUND" };
    }

    await prisma.$transaction(async (tx) => {
      await tx.farmer.update({
        where: { id: farmerId },
        data: { deletedAt: null },
      });

      // Restore User: clear deletedAt while strictly preserving administrative active status
      await tx.user.update({
        where: { id: farmer.userId },
        data: {
          deletedAt: null,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farmer",
        entityId: farmerId,
        action: AuditAction.UPDATE,
        after: { id: farmer.id, restored: true },
      });
    });

    return { message: "Farmer restored successfully" };
  }
}

export const farmerService = new FarmerService();
