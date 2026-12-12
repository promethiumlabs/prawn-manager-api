import { Role, AuditAction } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { CreatePondInput, UpdatePondInput, ListPondsQuery } from "./pond.schema.js";
import type { PondDTO } from "./pond.types.js";

export class PondService {
  /**
   * Creates a pond under a verified Farm -> Farmer hierarchy.
   */
  async createPond(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreatePondInput
  ): Promise<PondDTO> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to create ponds", code: "FORBIDDEN" };
    }

    // 1. Verify Farm exists, belongs to tenant, and is active
    const farm = await prisma.farm.findFirst({
      where: {
        id: input.farmId,
        tenantId,
        deletedAt: null,
      },
      include: {
        farmer: {
          include: { user: true },
        },
      },
    });

    if (!farm) {
      throw { statusCode: 404, message: "Farm not found in current tenant", code: "NOT_FOUND" };
    }

    if (farm.farmer.deletedAt !== null || !farm.farmer.user.active) {
      throw { statusCode: 400, message: "Owning farmer is inactive or deleted", code: "INVALID_FARMER" };
    }

    // 2. Validate Farmer ID consistency if supplied
    if (input.farmerId && input.farmerId !== farm.farmerId) {
      throw {
        statusCode: 400,
        message: "Farmer ID does not match the owning farmer of the specified farm",
        code: "RELATIONSHIP_MISMATCH",
      };
    }

    const effectiveFarmerId = farm.farmerId;

    return prisma.$transaction(async (tx) => {
      const pond = await tx.pond.create({
        data: {
          tenantId,
          farmId: farm.id,
          farmerId: effectiveFarmerId,
          number: input.number,
          wsa: input.wsa,
          stocking: input.stocking,
          density: input.density,
          stockingDate: new Date(input.stockingDate),
          waterSource: input.waterSource,
          waterOther: input.waterOther || "",
          salinity: input.salinity,
          soil: input.soil,
          soilOther: input.soilOther || "",
          preparation: input.preparation || {},
          waterPreparation: input.waterPreparation || {},
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Pond",
        entityId: pond.id,
        action: AuditAction.CREATE,
        after: {
          id: pond.id,
          farmId: pond.farmId,
          farmerId: pond.farmerId,
          number: pond.number,
          wsa: Number(pond.wsa),
          stocking: pond.stocking,
        },
      });

      return {
        id: pond.id,
        tenantId: pond.tenantId,
        farmId: pond.farmId,
        farmerId: pond.farmerId,
        number: pond.number,
        wsa: Number(pond.wsa),
        stocking: pond.stocking,
        density: Number(pond.density),
        stockingDate: pond.stockingDate.toISOString().slice(0, 10),
        waterSource: pond.waterSource,
        waterOther: pond.waterOther,
        salinity: pond.salinity,
        soil: pond.soil,
        soilOther: pond.soilOther,
        preparation: pond.preparation,
        waterPreparation: pond.waterPreparation,
        created: pond.created.toISOString(),
        updated: pond.updated.toISOString(),
      };
    });
  }

  /**
   * Lists ponds scoped to tenant and permissions.
   */
  async listPonds(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListPondsQuery
  ): Promise<{ data: PondDTO[]; total: number; page: number; limit: number }> {
    const isFarmUser = actor.role === Role.FARM_USER;

    const where: any = {
      tenantId,
      deletedAt: null,
    };

    if (isFarmUser) {
      where.farmerId = actor.farmerId;
    } else {
      if (query.farmerId) where.farmerId = query.farmerId;
      if (query.farmId) where.farmId = query.farmId;
    }

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.max(1, Number(query?.limit) || 50);
    const skip = (page - 1) * limit;
    const [ponds, total] = await Promise.all([
      prisma.pond.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ farmId: "asc" }, { number: "asc" }],
      }),
      prisma.pond.count({ where }),
    ]);

    const data: PondDTO[] = ponds.map((p) => ({
      id: p.id,
      tenantId: p.tenantId,
      farmId: p.farmId,
      farmerId: p.farmerId,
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
      preparation: p.preparation as Record<string, any>,
      waterPreparation: p.waterPreparation as Record<string, any>,
      created: p.created.toISOString(),
      updated: p.updated.toISOString(),
    }));

    return { data, total, page, limit };
  }

  /**
   * Gets single pond details.
   */
  async getPondById(
    pondId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<PondDTO> {
    const pond = await prisma.pond.findFirst({
      where: {
        id: pondId,
        deletedAt: null,
      },
    });

    if (!pond) {
      throw { statusCode: 404, message: "Pond not found", code: "NOT_FOUND" };
    }

    if (actor.role !== Role.SUPER_ADMIN && pond.tenantId !== tenantId) {
      throw { statusCode: 403, message: "Access denied to pond in another tenant", code: "FORBIDDEN" };
    }

    if (actor.role === Role.FARM_USER && pond.farmerId !== actor.farmerId) {
      throw { statusCode: 403, message: "Access denied to another farmer's pond", code: "FORBIDDEN" };
    }

    return {
      id: pond.id,
      tenantId: pond.tenantId,
      farmId: pond.farmId,
      farmerId: pond.farmerId,
      number: pond.number,
      wsa: Number(pond.wsa),
      stocking: pond.stocking,
      density: Number(pond.density),
      stockingDate: pond.stockingDate.toISOString().slice(0, 10),
      waterSource: pond.waterSource,
      waterOther: pond.waterOther,
      salinity: pond.salinity,
      soil: pond.soil,
      soilOther: pond.soilOther,
      preparation: pond.preparation,
      waterPreparation: pond.waterPreparation,
      created: pond.created.toISOString(),
      updated: pond.updated.toISOString(),
    };
  }

  /**
   * Updates pond metrics without altering farm/farmer ownership.
   */
  async updatePond(
    pondId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdatePondInput
  ): Promise<PondDTO> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to update ponds", code: "FORBIDDEN" };
    }

    const pond = await prisma.pond.findFirst({
      where: { id: pondId, tenantId, deletedAt: null },
    });

    if (!pond) {
      throw { statusCode: 404, message: "Pond not found", code: "NOT_FOUND" };
    }

    const beforeState = {
      number: pond.number,
      wsa: Number(pond.wsa),
      stocking: pond.stocking,
      density: Number(pond.density),
      salinity: pond.salinity,
    };

    const updateData: any = {};
    if (input.number !== undefined) updateData.number = input.number;
    if (input.wsa !== undefined) updateData.wsa = input.wsa;
    if (input.stocking !== undefined) updateData.stocking = input.stocking;
    if (input.density !== undefined) updateData.density = input.density;
    if (input.stockingDate !== undefined) updateData.stockingDate = new Date(input.stockingDate);
    if (input.waterSource !== undefined) updateData.waterSource = input.waterSource;
    if (input.waterOther !== undefined) updateData.waterOther = input.waterOther;
    if (input.salinity !== undefined) updateData.salinity = input.salinity;
    if (input.soil !== undefined) updateData.soil = input.soil;
    if (input.soilOther !== undefined) updateData.soilOther = input.soilOther;
    if (input.preparation !== undefined) updateData.preparation = input.preparation;
    if (input.waterPreparation !== undefined) updateData.waterPreparation = input.waterPreparation;

    return prisma.$transaction(async (tx) => {
      const updatedPond = await tx.pond.update({
        where: { id: pondId },
        data: updateData,
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Pond",
        entityId: pond.id,
        action: AuditAction.UPDATE,
        before: beforeState,
        after: {
          number: updatedPond.number,
          wsa: Number(updatedPond.wsa),
          stocking: updatedPond.stocking,
          density: Number(updatedPond.density),
          salinity: updatedPond.salinity,
        },
      });

      return {
        id: updatedPond.id,
        tenantId: updatedPond.tenantId,
        farmId: updatedPond.farmId,
        farmerId: updatedPond.farmerId,
        number: updatedPond.number,
        wsa: Number(updatedPond.wsa),
        stocking: updatedPond.stocking,
        density: Number(updatedPond.density),
        stockingDate: updatedPond.stockingDate.toISOString().slice(0, 10),
        waterSource: updatedPond.waterSource,
        waterOther: updatedPond.waterOther,
        salinity: updatedPond.salinity,
        soil: updatedPond.soil,
        soilOther: updatedPond.soilOther,
        preparation: updatedPond.preparation,
        waterPreparation: updatedPond.waterPreparation,
        created: updatedPond.created.toISOString(),
        updated: updatedPond.updated.toISOString(),
      };
    });
  }

  /**
   * Soft deletes a pond.
   */
  async deletePond(
    pondId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    if (actor.role === Role.FARM_USER) {
      throw { statusCode: 403, message: "Farm users are not permitted to delete ponds", code: "FORBIDDEN" };
    }

    const pond = await prisma.pond.findFirst({
      where: { id: pondId, tenantId, deletedAt: null },
    });

    if (!pond) {
      throw { statusCode: 404, message: "Pond not found", code: "NOT_FOUND" };
    }

    await prisma.$transaction(async (tx) => {
      await tx.pond.update({
        where: { id: pondId },
        data: { deletedAt: new Date() },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Pond",
        entityId: pondId,
        action: AuditAction.DELETE,
        before: { id: pond.id, number: pond.number, farmId: pond.farmId, farmerId: pond.farmerId },
      });
    });

    return { message: "Pond deleted successfully" };
  }
}

export const pondService = new PondService();

export function toPondDTO(pond: any): PondDTO {
  return {
    id: pond.id,
    tenantId: pond.tenantId,
    farmId: pond.farmId,
    farmerId: pond.farmerId,
    number: pond.number,
    wsa: Number(pond.wsa),
    stocking: pond.stocking,
    density: Number(pond.density),
    stockingDate: pond.stockingDate.toISOString().slice(0, 10),
    waterSource: pond.waterSource,
    waterOther: pond.waterOther,
    salinity: pond.salinity,
    soil: pond.soil,
    soilOther: pond.soilOther,
    preparation: pond.preparation as Record<string, any>,
    waterPreparation: pond.waterPreparation as Record<string, any>,
    created: pond.created.toISOString(),
    updated: pond.updated.toISOString(),
  };
}
