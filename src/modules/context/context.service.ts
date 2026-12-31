import { AuditAction } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import { toFarmDTO } from "../farms/farm.service.js";
import { toPondDTO } from "../ponds/pond.service.js";
import { PLATFORM_TENANT_ID } from "../auth/auth.types.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { ContextSelectionDTO, UpdateSelectionInput } from "./context.types.js";

export class ContextService {
  async getSelection(
    actor: AuthenticatedUser,
    requestedFarmerId?: string,
    requestedTenantId?: string
  ): Promise<ContextSelectionDTO | null> {
    let effectiveTenantId: string;
    let targetFarmerId: string | undefined;

    if (actor.role === "FARM_USER") {
      if (!actor.farmerId) {
        throw new Error("Farmer account association not found for user");
      }
      effectiveTenantId = actor.tenantId;
      targetFarmerId = actor.farmerId;
    } else if (actor.role === "MASTER") {
      effectiveTenantId = actor.tenantId;
      if (requestedTenantId && requestedTenantId !== actor.tenantId) {
        const error = new Error("Forbidden: Cross-tenant selection is not permitted");
        (error as any).statusCode = 403;
        throw error;
      }
      if (requestedFarmerId) {
        targetFarmerId = requestedFarmerId;
      } else {
        const firstFarmer = await prisma.farmer.findFirst({
          where: {
            tenantId: effectiveTenantId,
            deletedAt: null,
          },
          orderBy: { id: "asc" },
        });
        targetFarmerId = firstFarmer?.id;
      }
    } else {
      // SUPER_ADMIN
      if (requestedTenantId === PLATFORM_TENANT_ID) {
        const error = new Error("Platform administration tenant cannot be used as an operational customer tenant");
        (error as any).statusCode = 400;
        throw error;
      }

      if (requestedTenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: requestedTenantId },
        });
        if (!targetTenant || !targetTenant.active) {
          const error = new Error("Customer tenant not found or inactive");
          (error as any).statusCode = 404;
          throw error;
        }
        effectiveTenantId = requestedTenantId;
      } else if (requestedFarmerId) {
        const farmerLookup = await prisma.farmer.findFirst({
          where: {
            id: requestedFarmerId, deletedAt: null,
            tenantId: { not: PLATFORM_TENANT_ID }, tenant: { active: true },
          },
        });
        if (!farmerLookup) {
          const error = new Error("Farmer not found in an active customer tenant");
          (error as any).statusCode = 404;
          throw error;
        }
        effectiveTenantId = farmerLookup.tenantId;
      } else {
        const error = new Error("tenantId or farmerId is required for platform administrator context query");
        (error as any).statusCode = 400;
        throw error;
      }

      if (requestedFarmerId) {
        targetFarmerId = requestedFarmerId;
      } else {
        const firstFarmer = await prisma.farmer.findFirst({
          where: {
            tenantId: effectiveTenantId,
            deletedAt: null,
          },
          orderBy: { id: "asc" },
        });
        targetFarmerId = firstFarmer?.id;
      }
    }

    if (!targetFarmerId) {
      return null;
    }

    // Verify farmer belongs to effectiveTenantId
    const farmer = await prisma.farmer.findFirst({
      where: {
        id: targetFarmerId,
        tenantId: effectiveTenantId,
        deletedAt: null,
      },
    });

    if (!farmer) {
      const error = new Error("Farmer not found in target tenant");
      (error as any).statusCode = 404;
      throw error;
    }

    // Load active farms for this farmer in effectiveTenantId
    const farms = await prisma.farm.findMany({
      where: {
        farmerId: targetFarmerId,
        tenantId: effectiveTenantId,
        deletedAt: null,
      },
      orderBy: { created: "asc" },
    });

    let currentSelection = await prisma.farmerSelection.findUnique({
      where: { farmerId: targetFarmerId },
    });

    let selectedFarmId = currentSelection?.farmId ?? null;
    let selectedPondId = currentSelection?.pondId ?? null;

    // Validate selected farm
    const isFarmValid = selectedFarmId && farms.some((f) => f.id === selectedFarmId);
    if (!isFarmValid) {
      // Auto-select if farmer has exactly one active farm
      if (farms.length === 1 && farms[0]) {
        selectedFarmId = farms[0].id;
      } else {
        selectedFarmId = null;
      }
      selectedPondId = null; // reset pond if farm is invalid/reset
    }

    // Load active ponds for selected farm
    let ponds: any[] = [];
    if (selectedFarmId) {
      ponds = await prisma.pond.findMany({
        where: {
          farmId: selectedFarmId,
          farmerId: targetFarmerId,
          tenantId: effectiveTenantId,
          deletedAt: null,
        },
        orderBy: { number: "asc" },
      });

      const isPondValid = selectedPondId && ponds.some((p) => p.id === selectedPondId);
      if (!isPondValid) {
        // Auto-select if farm has exactly one active pond
        if (ponds.length === 1 && ponds[0]) {
          selectedPondId = ponds[0].id;
        } else {
          selectedPondId = null;
        }
      }
    } else {
      selectedPondId = null;
    }

    // Persist auto-selection if changed or missing
    if (
      !currentSelection ||
      currentSelection.farmId !== selectedFarmId ||
      currentSelection.pondId !== selectedPondId
    ) {
      currentSelection = await prisma.farmerSelection.upsert({
        where: { farmerId: targetFarmerId },
        update: {
          farmId: selectedFarmId,
          pondId: selectedPondId,
        },
        create: {
          farmerId: targetFarmerId,
          farmId: selectedFarmId,
          pondId: selectedPondId,
          lastDate: null,
        },
      });
    }

    return {
      farmerId: targetFarmerId,
      farmId: selectedFarmId,
      pondId: selectedPondId,
      lastDate: currentSelection.lastDate ? currentSelection.lastDate.toISOString().slice(0, 10) : null,
      updatedAt: currentSelection.updatedAt.toISOString(),
      availableFarms: farms.map(toFarmDTO),
      availablePonds: ponds.map(toPondDTO),
    };
  }

  async updateSelection(actor: AuthenticatedUser, input: UpdateSelectionInput): Promise<ContextSelectionDTO> {
    let effectiveTenantId: string;
    let targetFarmerId: string;

    if (actor.role === "FARM_USER") {
      if (!actor.farmerId) {
        throw new Error("Farmer account association not found for user");
      }
      if (input.farmerId && input.farmerId !== actor.farmerId) {
        const error = new Error("Forbidden: Cannot modify another farmer's selection context");
        (error as any).statusCode = 403;
        throw error;
      }
      effectiveTenantId = actor.tenantId;
      targetFarmerId = actor.farmerId;
    } else if (actor.role === "MASTER") {
      effectiveTenantId = actor.tenantId;
      if (input.tenantId && input.tenantId !== actor.tenantId) {
        const error = new Error("Forbidden: Cross-tenant selection is not permitted");
        (error as any).statusCode = 403;
        throw error;
      }
      if (!input.farmerId) {
        const error = new Error("farmerId is required for selection update");
        (error as any).statusCode = 400;
        throw error;
      }
      targetFarmerId = input.farmerId;
    } else {
      // SUPER_ADMIN
      if (input.tenantId === PLATFORM_TENANT_ID) {
        const error = new Error("Platform administration tenant cannot be used as an operational customer tenant");
        (error as any).statusCode = 400;
        throw error;
      }

      if (!input.farmerId) {
        const error = new Error("farmerId is required for selection update");
        (error as any).statusCode = 400;
        throw error;
      }

      if (input.tenantId) {
        const targetTenant = await prisma.tenant.findUnique({
          where: { id: input.tenantId },
        });
        if (!targetTenant || !targetTenant.active) {
          const error = new Error("Customer tenant not found or inactive");
          (error as any).statusCode = 404;
          throw error;
        }
        effectiveTenantId = input.tenantId;
      } else {
        const farmerLookup = await prisma.farmer.findFirst({
          where: {
            id: input.farmerId, deletedAt: null,
            tenantId: { not: PLATFORM_TENANT_ID }, tenant: { active: true },
          },
        });
        if (!farmerLookup) {
          const error = new Error("Farmer not found in a valid customer tenant");
          (error as any).statusCode = 404;
          throw error;
        }
        effectiveTenantId = farmerLookup.tenantId;
      }

      targetFarmerId = input.farmerId;
    }

    // Verify farmer belongs to effectiveTenantId
    const farmer = await prisma.farmer.findFirst({
      where: {
        id: targetFarmerId,
        tenantId: effectiveTenantId,
        deletedAt: null,
      },
    });

    if (!farmer) {
      const error = new Error("Farmer not found in target tenant");
      (error as any).statusCode = 404;
      throw error;
    }

    const currentSelection = await prisma.farmerSelection.findUnique({
      where: { farmerId: targetFarmerId },
    });

    // Determine target farmId
    let farmIdToSet: string | null = currentSelection?.farmId ?? null;
    if (input.farmId !== undefined) {
      farmIdToSet = input.farmId;
    }

    // If farmId is being set, verify it belongs to farmer and effectiveTenantId
    if (farmIdToSet !== null) {
      const farm = await prisma.farm.findFirst({
        where: {
          id: farmIdToSet,
          farmerId: targetFarmerId,
          tenantId: effectiveTenantId,
          deletedAt: null,
        },
      });

      if (!farm) {
        const error = new Error("Farm not found or does not belong to this farmer");
        (error as any).statusCode = 400;
        throw error;
      }
    }

    // Determine target pondId
    let pondIdToSet: string | null = currentSelection?.pondId ?? null;
    if (farmIdToSet === null) {
      pondIdToSet = null;
    } else if (input.pondId !== undefined) {
      pondIdToSet = input.pondId;
    }

    // If pondId is being set, verify it belongs to the selected farm, farmer, and effectiveTenantId
    if (pondIdToSet !== null) {
      if (!farmIdToSet) {
        const error = new Error("Cannot select a pond without selecting a farm");
        (error as any).statusCode = 400;
        throw error;
      }

      const pond = await prisma.pond.findFirst({
        where: {
          id: pondIdToSet,
          farmId: farmIdToSet,
          farmerId: targetFarmerId,
          tenantId: effectiveTenantId,
          deletedAt: null,
        },
      });

      if (!pond) {
        const error = new Error("Pond not found or does not belong to the selected farm");
        (error as any).statusCode = 400;
        throw error;
      }
    }

    const updateData: {
      farmId: string | null;
      pondId: string | null;
      lastDate?: Date | null;
    } = {
      farmId: farmIdToSet,
      pondId: pondIdToSet,
    };

    if (input.lastDate !== undefined) {
      updateData.lastDate = input.lastDate ? new Date(input.lastDate) : null;
    }

    const updated = await prisma.farmerSelection.upsert({
      where: { farmerId: targetFarmerId },
      update: updateData,
      create: {
        farmerId: targetFarmerId,
        farmId: farmIdToSet,
        pondId: pondIdToSet,
        lastDate: input.lastDate ? new Date(input.lastDate) : null,
      },
    });

    await recordAudit({
      tenantId: effectiveTenantId,
      actor,
      entity: "FarmerSelection",
      action: AuditAction.UPDATE,
      entityId: targetFarmerId,
      before: currentSelection,
      after: updated,
    });

    // Load fresh available options for DTO
    const farms = await prisma.farm.findMany({
      where: {
        farmerId: targetFarmerId,
        tenantId: effectiveTenantId,
        deletedAt: null,
      },
      orderBy: { created: "asc" },
    });

    let ponds: any[] = [];
    if (updated.farmId) {
      ponds = await prisma.pond.findMany({
        where: {
          farmId: updated.farmId,
          farmerId: targetFarmerId,
          tenantId: effectiveTenantId,
          deletedAt: null,
        },
        orderBy: { number: "asc" },
      });
    }

    return {
      farmerId: targetFarmerId,
      farmId: updated.farmId,
      pondId: updated.pondId,
      lastDate: updated.lastDate ? updated.lastDate.toISOString().slice(0, 10) : null,
      updatedAt: updated.updatedAt.toISOString(),
      availableFarms: farms.map(toFarmDTO),
      availablePonds: ponds.map(toPondDTO),
    };
  }
}

export const contextService = new ContextService();
