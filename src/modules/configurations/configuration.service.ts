import { AuditAction, ConfigType, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type {
  CreateConfigurationInput,
  UpdateConfigurationInput,
  ListConfigurationsQuery,
  CreateAssignmentInput,
  ApplicableConfigurationsQuery,
} from "./configuration.schema.js";
import type {
  ConfigurationDTO,
  ConfigurationAssignmentDTO,
  ApplicableConfigurationsDTO,
} from "./configuration.types.js";

export class ConfigurationService {
  /**
   * Create configuration item (MASTER or SUPER_ADMIN).
   */
  async createConfiguration(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateConfigurationInput
  ): Promise<ConfigurationDTO> {
    return prisma.$transaction(async (tx) => {
      // Check duplicate name within tenant and type
      const existing = await tx.configuration.findFirst({
        where: {
          tenantId,
          type: input.type,
          name: {
            equals: input.name,
            mode: "insensitive",
          },
        },
      });

      if (existing) {
        const error = new Error(`A configuration with name '${input.name}' already exists for type '${input.type}'`);
        (error as any).statusCode = 409;
        throw error;
      }

      const config = await tx.configuration.create({
        data: {
          tenantId,
          type: input.type,
          name: input.name,
          time: input.time ?? null,
          active: input.active ?? true,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Configuration",
        entityId: config.id,
        action: AuditAction.CREATE,
        after: config,
      });

      return config;
    });
  }

  /**
   * List configurations within tenant.
   */
  async listConfigurations(
    tenantId: string,
    query: ListConfigurationsQuery
  ): Promise<ConfigurationDTO[]> {
    const where: Prisma.ConfigurationWhereInput = {
      tenantId,
    };

    if (query.type) {
      where.type = query.type;
    }

    if (query.active !== undefined) {
      where.active = query.active;
    }

    return prisma.configuration.findMany({
      where,
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
  }

  /**
   * Get single configuration by ID.
   */
  async getConfigurationById(
    configId: string,
    tenantId: string
  ): Promise<ConfigurationDTO> {
    const config = await prisma.configuration.findFirst({
      where: {
        id: configId,
        tenantId,
      },
    });

    if (!config) {
      const error = new Error("Configuration not found");
      (error as any).statusCode = 404;
      throw error;
    }

    return config;
  }

  /**
   * Update configuration.
   */
  async updateConfiguration(
    configId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateConfigurationInput
  ): Promise<ConfigurationDTO> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.configuration.findFirst({
        where: {
          id: configId,
          tenantId,
        },
      });

      if (!existing) {
        const error = new Error("Configuration not found");
        (error as any).statusCode = 404;
        throw error;
      }

      if (input.name && input.name.toLowerCase() !== existing.name.toLowerCase()) {
        const duplicate = await tx.configuration.findFirst({
          where: {
            tenantId,
            type: existing.type,
            name: {
              equals: input.name,
              mode: "insensitive",
            },
            id: { not: configId },
          },
        });

        if (duplicate) {
          const error = new Error(`A configuration with name '${input.name}' already exists for type '${existing.type}'`);
          (error as any).statusCode = 409;
          throw error;
        }
      }

      const updated = await tx.configuration.update({
        where: { id: configId },
        data: {
          name: input.name ?? existing.name,
          time: input.time !== undefined ? input.time : existing.time,
          active: input.active !== undefined ? input.active : existing.active,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Configuration",
        entityId: updated.id,
        action: AuditAction.UPDATE,
        before: existing,
        after: updated,
      });

      return updated;
    });
  }

  /**
   * Delete or deactivate configuration.
   * If referenced by feed records, soft-deactivate instead of hard delete.
   */
  async deleteConfiguration(
    configId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string; deactivated?: boolean }> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.configuration.findFirst({
        where: { id: configId, tenantId },
      });

      if (!existing) {
        const error = new Error("Configuration not found");
        (error as any).statusCode = 404;
        throw error;
      }

      // Check if referenced by FeedRecord (feedCodeId)
      const feedRecordUsage = await tx.feedRecord.findFirst({
        where: {
          tenantId,
          feedCodeId: configId,
        },
      });

      if (feedRecordUsage) {
        // Soft deactivate to preserve historical integrity
        const updated = await tx.configuration.update({
          where: { id: configId },
          data: { active: false },
        });

        await recordAudit(tx, {
          tenantId,
          actor,
          entity: "Configuration",
          entityId: configId,
          action: AuditAction.UPDATE,
          before: existing,
          after: updated,
        });

        return { message: "Configuration is referenced by historical records; deactivated instead of deleted", deactivated: true };
      }

      // Cascade remove assignments if safe to delete
      await tx.configurationAssignment.deleteMany({
        where: { configurationId: configId, tenantId },
      });

      await tx.configuration.delete({
        where: { id: configId },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Configuration",
        entityId: configId,
        action: AuditAction.DELETE,
        before: existing,
      });

      return { message: "Configuration deleted successfully" };
    });
  }

  /**
   * Create configuration assignment (single-target: Farmer XOR Pond).
   */
  async createAssignment(
    configId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateAssignmentInput
  ): Promise<ConfigurationAssignmentDTO> {
    return prisma.$transaction(async (tx) => {
      // 1. Verify configuration exists
      const config = await tx.configuration.findFirst({
        where: { id: configId, tenantId },
      });

      if (!config) {
        const error = new Error("Configuration not found");
        (error as any).statusCode = 404;
        throw error;
      }

      // 2. Target validation
      if (input.farmerId) {
        const farmer = await tx.farmer.findFirst({
          where: { id: input.farmerId, tenantId, deletedAt: null },
        });
        if (!farmer) {
          const error = new Error("Target farmer not found in tenant");
          (error as any).statusCode = 404;
          throw error;
        }

        // Check duplicate assignment
        const existingAssignment = await tx.configurationAssignment.findFirst({
          where: {
            tenantId,
            configurationId: configId,
            farmerId: input.farmerId,
          },
        });
        if (existingAssignment) {
          const error = new Error("This configuration is already assigned to the specified farmer");
          (error as any).statusCode = 409;
          throw error;
        }

        const assignment = await tx.configurationAssignment.create({
          data: {
            tenantId,
            configurationId: configId,
            farmerId: input.farmerId,
            pondId: null,
          },
        });

        await recordAudit(tx, {
          tenantId,
          actor,
          entity: "ConfigurationAssignment",
          entityId: assignment.id,
          action: AuditAction.CREATE,
          after: assignment,
        });

        return assignment;
      } else if (input.pondId) {
        // Validate pond and hierarchy
        const pond = await tx.pond.findFirst({
          where: { id: input.pondId, tenantId, deletedAt: null },
          include: {
            farm: {
              include: {
                farmer: true,
              },
            },
          },
        });

        if (!pond || !pond.farm || pond.farm.deletedAt || !pond.farm.farmer || pond.farm.farmer.deletedAt) {
          const error = new Error("Target pond or its parent farm/farmer not found or inactive in tenant");
          (error as any).statusCode = 404;
          throw error;
        }

        // Check duplicate assignment
        const existingAssignment = await tx.configurationAssignment.findFirst({
          where: {
            tenantId,
            configurationId: configId,
            pondId: input.pondId,
          },
        });
        if (existingAssignment) {
          const error = new Error("This configuration is already assigned to the specified pond");
          (error as any).statusCode = 409;
          throw error;
        }

        const assignment = await tx.configurationAssignment.create({
          data: {
            tenantId,
            configurationId: configId,
            farmerId: null,
            pondId: input.pondId,
          },
        });

        await recordAudit(tx, {
          tenantId,
          actor,
          entity: "ConfigurationAssignment",
          entityId: assignment.id,
          action: AuditAction.CREATE,
          after: assignment,
        });

        return assignment;
      } else {
        const error = new Error("Either farmerId or pondId must be provided");
        (error as any).statusCode = 400;
        throw error;
      }
    });
  }

  /**
   * List assignments for a configuration.
   */
  async listAssignments(
    configId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<ConfigurationAssignmentDTO[]> {
    const farmerId = actor.role === "FARM_USER" ? actor.farmerId : undefined;
    if (actor.role === "FARM_USER" && !farmerId) throw { statusCode: 403, message: "Farmer profile required" };
    const config = await prisma.configuration.findFirst({
      where: { id: configId, tenantId },
    });

    if (!config) {
      const error = new Error("Configuration not found");
      (error as any).statusCode = 404;
      throw error;
    }

    return prisma.configurationAssignment.findMany({
      where: {
        configurationId: configId,
        tenantId,
        ...(farmerId && { OR: [{ farmerId }, { pond: { farmerId } }] }),
      },
    });
  }

  /**
   * Delete an assignment.
   */
  async deleteAssignment(
    configId: string,
    assignmentId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    return prisma.$transaction(async (tx) => {
      const assignment = await tx.configurationAssignment.findFirst({
        where: {
          id: assignmentId,
          configurationId: configId,
          tenantId,
        },
      });

      if (!assignment) {
        const error = new Error("Assignment not found");
        (error as any).statusCode = 404;
        throw error;
      }

      await tx.configurationAssignment.delete({
        where: { id: assignmentId },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "ConfigurationAssignment",
        entityId: assignmentId,
        action: AuditAction.DELETE,
        before: assignment,
      });

      return { message: "Assignment removed successfully" };
    });
  }

  /**
   * Retrieve applicable configurations for a given operational context (pondId and/or farmerId).
   */
  async getApplicableConfigurations(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ApplicableConfigurationsQuery
  ): Promise<ApplicableConfigurationsDTO> {
    let effectiveFarmerId = query.farmerId;
    let pondId = query.pondId;

    // Enforce FARM_USER context restriction
    if (actor.role === "FARM_USER") {
      if (!actor.farmerId) {
        const error = new Error("Farmer account is not associated with a farmer profile");
        (error as any).statusCode = 403;
        throw error;
      }
      effectiveFarmerId = actor.farmerId;
    }

    let farmerPondId: string | undefined = undefined;

    if (pondId) {
      const pond = await prisma.pond.findFirst({
        where: { id: pondId, tenantId, deletedAt: null },
        include: { farm: true },
      });

      if (!pond) {
        const error = new Error("Pond not found");
        (error as any).statusCode = 404;
        throw error;
      }

      if (actor.role === "FARM_USER" && pond.farm.farmerId !== actor.farmerId) {
        const error = new Error("Access denied to pond outside your assigned farmer profile");
        (error as any).statusCode = 403;
        throw error;
      }

      effectiveFarmerId = pond.farm.farmerId;
      farmerPondId = pond.id;
    }

    // 1. Get all active configurations for this tenant
    const allActiveConfigs = await prisma.configuration.findMany({
      where: {
        tenantId,
        active: true,
      },
      include: {
        assignments: true,
      },
      orderBy: { name: "asc" },
    });

    // 2. Filter applicable configurations:
    const applicable = allActiveConfigs.filter((cfg) => {
      if (cfg.assignments.length === 0) {
        return true; // global default
      }

      if (farmerPondId && cfg.assignments.some((a) => a.pondId === farmerPondId)) {
        return true;
      }

      if (effectiveFarmerId && cfg.assignments.some((a) => a.farmerId === effectiveFarmerId)) {
        return true;
      }

      return false;
    });

    const feedCodes = applicable
      .filter((c) => c.type === ConfigType.FEED_CODE)
      .map(({ assignments, ...c }) => c);

    const feedingTimings = applicable
      .filter((c) => c.type === ConfigType.FEEDING_TIMING)
      .map(({ assignments, ...c }) => c);

    const applications = applicable
      .filter((c) => c.type === ConfigType.APPLICATION)
      .map(({ assignments, ...c }) => c);

    return {
      feedCodes,
      feedingTimings,
      applications,
    };
  }
}

export const configurationService = new ConfigurationService();
