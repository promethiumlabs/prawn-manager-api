import { Role, AuditAction } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { CreateFarmInput, UpdateFarmInput, ListFarmsQuery } from "./farm.schema.js";
import type { FarmDTO } from "./farm.types.js";

export class FarmService {
  /**
   * Creates a new farm under a verified farmer.
   */
  async createFarm(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateFarmInput
  ): Promise<FarmDTO> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to create farms", code: "FORBIDDEN" };
    }

    // Verify farmer exists in tenant and is active
    const farmer = await prisma.farmer.findFirst({
      where: {
        id: input.farmerId,
        tenantId,
        deletedAt: null,
      },
      include: { user: true },
    });

    if (!farmer || farmer.user.deletedAt !== null || !farmer.user.active) {
      throw { statusCode: 400, message: "Farmer is invalid, inactive, or not found", code: "INVALID_FARMER" };
    }

    return prisma.$transaction(async (tx) => {
      const farm = await tx.farm.create({
        data: {
          tenantId,
          farmerId: input.farmerId,
          name: input.name,
          location: input.location,
          owner: input.owner,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farm",
        entityId: farm.id,
        action: AuditAction.CREATE,
        after: {
          id: farm.id,
          farmerId: farm.farmerId,
          name: farm.name,
          location: farm.location,
          owner: farm.owner,
        },
      });

      return {
        id: farm.id,
        tenantId: farm.tenantId,
        farmerId: farm.farmerId,
        name: farm.name,
        location: farm.location,
        owner: farm.owner,
        created: farm.created.toISOString(),
        updated: farm.updated.toISOString(),
        pondsCount: 0,
      };
    });
  }

  /**
   * Lists farms scoped to the authenticated tenant and permissions.
   */
  async listFarms(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListFarmsQuery
  ): Promise<{ data: FarmDTO[]; total: number; page: number; limit: number }> {
    const isFarmUser = actor.role === Role.FARM_USER;

    const where: any = {
      tenantId,
      deletedAt: null,
    };

    if (isFarmUser) {
      // Strictly restrict farm user to their own farmerId
      where.farmerId = actor.farmerId;
    } else if (query.farmerId) {
      where.farmerId = query.farmerId;
    }

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.max(1, Number(query?.limit) || 50);
    const skip = (page - 1) * limit;
    const [farms, total] = await Promise.all([
      prisma.farm.findMany({
        where,
        include: {
          _count: {
            select: { ponds: { where: { deletedAt: null } } },
          },
        },
        skip,
        take: limit,
        orderBy: { name: "asc" },
      }),
      prisma.farm.count({ where }),
    ]);

    const data: FarmDTO[] = farms.map((f) => ({
      id: f.id,
      tenantId: f.tenantId,
      farmerId: f.farmerId,
      name: f.name,
      location: f.location,
      owner: f.owner,
      created: f.created.toISOString(),
      updated: f.updated.toISOString(),
      pondsCount: f._count.ponds,
    }));

    return { data, total, page, limit };
  }

  /**
   * Gets farm details with its active ponds.
   */
  async getFarmById(
    farmId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<FarmDTO> {
    const farm = await prisma.farm.findFirst({
      where: {
        id: farmId,
        deletedAt: null,
      },
      include: {
        ponds: {
          where: { deletedAt: null },
          orderBy: { number: "asc" },
        },
      },
    });

    if (!farm) {
      throw { statusCode: 404, message: "Farm not found", code: "NOT_FOUND" };
    }

    // Tenant check
    if (actor.role !== Role.SUPER_ADMIN && farm.tenantId !== tenantId) {
      throw { statusCode: 403, message: "Access denied to farm in another tenant", code: "FORBIDDEN" };
    }

    // Farmer user access check
    if (actor.role === Role.FARM_USER && farm.farmerId !== actor.farmerId) {
      throw { statusCode: 403, message: "Access denied to another farmer's farm", code: "FORBIDDEN" };
    }

    return {
      id: farm.id,
      tenantId: farm.tenantId,
      farmerId: farm.farmerId,
      name: farm.name,
      location: farm.location,
      owner: farm.owner,
      created: farm.created.toISOString(),
      updated: farm.updated.toISOString(),
      pondsCount: farm.ponds.length,
      ponds: farm.ponds.map((p) => ({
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
    };
  }

  /**
   * Updates farm details without altering farmer ownership.
   */
  async updateFarm(
    farmId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateFarmInput
  ): Promise<FarmDTO> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to update farms", code: "FORBIDDEN" };
    }

    const farm = await prisma.farm.findFirst({
      where: { id: farmId, tenantId, deletedAt: null },
    });

    if (!farm) {
      throw { statusCode: 404, message: "Farm not found", code: "NOT_FOUND" };
    }

    const beforeState = {
      name: farm.name,
      location: farm.location,
      owner: farm.owner,
    };

    return prisma.$transaction(async (tx) => {
      const updatedFarm = await tx.farm.update({
        where: { id: farmId },
        data: {
          name: input.name ?? farm.name,
          location: input.location ?? farm.location,
          owner: input.owner ?? farm.owner,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farm",
        entityId: farm.id,
        action: AuditAction.UPDATE,
        before: beforeState,
        after: {
          name: updatedFarm.name,
          location: updatedFarm.location,
          owner: updatedFarm.owner,
        },
      });

      return {
        id: updatedFarm.id,
        tenantId: updatedFarm.tenantId,
        farmerId: updatedFarm.farmerId,
        name: updatedFarm.name,
        location: updatedFarm.location,
        owner: updatedFarm.owner,
        created: updatedFarm.created.toISOString(),
        updated: updatedFarm.updated.toISOString(),
      };
    });
  }

  /**
   * Soft deletes a farm.
   */
  async deleteFarm(
    farmId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to delete farms", code: "FORBIDDEN" };
    }

    const farm = await prisma.farm.findFirst({
      where: { id: farmId, tenantId, deletedAt: null },
    });

    if (!farm) {
      throw { statusCode: 404, message: "Farm not found", code: "NOT_FOUND" };
    }

    const activePonds = await prisma.pond.findMany({
      where: { farmId, deletedAt: null },
    });

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.farm.update({
        where: { id: farmId },
        data: { deletedAt: now },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Farm",
        entityId: farmId,
        action: AuditAction.DELETE,
        before: { id: farm.id, name: farm.name, farmerId: farm.farmerId },
      });

      // Also soft-delete active child ponds and record individual audit for each pond
      if (activePonds.length > 0) {
        await tx.pond.updateMany({
          where: { farmId, deletedAt: null },
          data: { deletedAt: now },
        });

        for (const pond of activePonds) {
          await recordAudit(tx, {
            tenantId,
            actor,
            entity: "Pond",
            entityId: pond.id,
            action: AuditAction.DELETE,
            before: {
              id: pond.id,
              number: pond.number,
              farmId: pond.farmId,
              farmerId: pond.farmerId,
            },
          });
        }
      }
    });

    return { message: "Farm deleted successfully" };
  }
}

export const farmService = new FarmService();

export function toFarmDTO(farm: any): FarmDTO {
  return {
    id: farm.id,
    tenantId: farm.tenantId,
    farmerId: farm.farmerId,
    name: farm.name,
    location: farm.location,
    owner: farm.owner,
    pondsCount: farm._count?.ponds,
    created: farm.created.toISOString(),
    updated: farm.updated.toISOString(),
  };
}
