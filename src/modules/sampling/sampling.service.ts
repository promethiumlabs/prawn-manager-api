import { AuditAction, Prisma, Role } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { calculateDoc } from "../../shared/calculations.js";
import type {
  CreateSamplingRecordInput,
  UpdateSamplingRecordInput,
  ListSamplingRecordsQuery,
} from "./sampling.schema.js";
import type { SamplingRecordDTO } from "./sampling.types.js";

function formatDateToIsoString(d: Date): string {
  return d.toISOString().split("T")[0]!;
}

function formatSamplingRecord(record: any): SamplingRecordDTO {
  return {
    id: record.id,
    tenantId: record.tenantId,
    farmerId: record.farmerId,
    pondId: record.pondId,
    date: formatDateToIsoString(record.date),
    previous: Number(record.previous),
    present: Number(record.present),
    weightGain: Number(record.weightGain),
    adg: Number(record.adg),
    sr: Number(record.sr),
    biomass: Number(record.biomass),
    totalFeed: Number(record.totalFeed),
    fcr: Number(record.fcr),
    doc: calculateDoc(record.pond.stockingDate, record.date),
    editor: record.editor,
    edited: record.edited,
    pond: {
      id: record.pond.id,
      number: record.pond.number,
      stockingDate: formatDateToIsoString(record.pond.stockingDate),
    },
  };
}

export class SamplingService {
  /**
   * Create a new Sampling record.
   * Unlike Feed and Tray, multiple Sampling records can exist for the same pond and date.
   * Creation does not overwrite existing records.
   */
  async createSamplingRecord(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateSamplingRecordInput
  ): Promise<SamplingRecordDTO> {
    const recordDate = new Date(input.date);
    recordDate.setUTCHours(0, 0, 0, 0);

    return prisma.$transaction(async (tx) => {
      // 1. Validate Pond exists, belongs to tenant, and fetch owning Farm and Farmer
      const pond = await tx.pond.findFirst({
        where: {
          id: input.pondId,
          tenantId,
          deletedAt: null,
        },
        include: {
          farm: {
            include: {
              farmer: {
                include: { user: true },
              },
            },
          },
        },
      });

      if (!pond || !pond.farm || pond.farm.deletedAt !== null) {
        const error = new Error("Pond not found or inactive in tenant");
        (error as any).statusCode = 404;
        throw error;
      }

      const owningFarmer = pond.farm.farmer;
      if (!owningFarmer || owningFarmer.deletedAt !== null || !owningFarmer.user.active) {
        const error = new Error("Owning farmer is inactive or deleted");
        (error as any).statusCode = 400;
        throw error;
      }

      // 2. Validate operational permissions
      if (actor.role === Role.FARM_USER) {
        if (!actor.farmerId || actor.farmerId !== owningFarmer.id) {
          const error = new Error("Access denied: You can only record sampling for your assigned farmer ponds");
          (error as any).statusCode = 403;
          throw error;
        }
      }

      // If farmerId was provided in body, verify it matches the pond's owning farmer
      if (input.farmerId && input.farmerId !== owningFarmer.id) {
        const error = new Error("Farmer ID does not match the owning farmer of the specified pond");
        (error as any).statusCode = 400;
        throw error;
      }

      const farmerId = owningFarmer.id;

      // 3. Create new Sampling record
      const createdRecord = await tx.samplingRecord.create({
        data: {
          tenantId,
          farmerId,
          pondId: pond.id,
          date: recordDate,
          previous: new Prisma.Decimal(input.previous),
          present: new Prisma.Decimal(input.present),
          weightGain: new Prisma.Decimal(input.weightGain),
          adg: new Prisma.Decimal(input.adg),
          sr: new Prisma.Decimal(input.sr),
          biomass: new Prisma.Decimal(input.biomass),
          totalFeed: new Prisma.Decimal(input.totalFeed),
          fcr: new Prisma.Decimal(input.fcr),
          editor: actor.name,
        },
        include: {
          pond: true,
        },
      });

      const formatted = formatSamplingRecord(createdRecord);

      // 4. Record Audit Log
      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "SamplingRecord",
        entityId: createdRecord.id,
        action: AuditAction.CREATE,
        after: formatted,
      });

      return formatted;
    });
  }

  /**
   * Update an existing Sampling record by ID.
   * Preserves record ID and validates tenant/farmer boundaries.
   */
  async updateSamplingRecord(
    recordId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateSamplingRecordInput
  ): Promise<SamplingRecordDTO> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.samplingRecord.findFirst({
        where: {
          id: recordId,
          tenantId,
        },
        include: {
          pond: true,
        },
      });

      if (!existing) {
        const error = new Error("Sampling record not found");
        (error as any).statusCode = 404;
        throw error;
      }

      if (actor.role === Role.FARM_USER && existing.farmerId !== actor.farmerId) {
        const error = new Error("Access denied: You cannot update sampling records outside your assigned farmer profile");
        (error as any).statusCode = 403;
        throw error;
      }

      let updatedDate = existing.date;
      if (input.date) {
        const d = new Date(input.date);
        d.setUTCHours(0, 0, 0, 0);
        updatedDate = d;
      }

      const updatedRecord = await tx.samplingRecord.update({
        where: { id: recordId },
        data: {
          date: updatedDate,
          previous: input.previous !== undefined ? new Prisma.Decimal(input.previous) : existing.previous,
          present: input.present !== undefined ? new Prisma.Decimal(input.present) : existing.present,
          weightGain: input.weightGain !== undefined ? new Prisma.Decimal(input.weightGain) : existing.weightGain,
          adg: input.adg !== undefined ? new Prisma.Decimal(input.adg) : existing.adg,
          sr: input.sr !== undefined ? new Prisma.Decimal(input.sr) : existing.sr,
          biomass: input.biomass !== undefined ? new Prisma.Decimal(input.biomass) : existing.biomass,
          totalFeed: input.totalFeed !== undefined ? new Prisma.Decimal(input.totalFeed) : existing.totalFeed,
          fcr: input.fcr !== undefined ? new Prisma.Decimal(input.fcr) : existing.fcr,
          editor: actor.name,
          edited: new Date(),
        },
        include: {
          pond: true,
        },
      });

      const beforeFormatted = formatSamplingRecord(existing);
      const afterFormatted = formatSamplingRecord(updatedRecord);

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "SamplingRecord",
        entityId: recordId,
        action: AuditAction.UPDATE,
        before: beforeFormatted,
        after: afterFormatted,
      });

      return afterFormatted;
    });
  }

  /**
   * List Sampling records with tenant scoping and FARM_USER boundary.
   */
  async listSamplingRecords(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListSamplingRecordsQuery
  ): Promise<{ data: SamplingRecordDTO[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 50);
    const skip = (page - 1) * limit;

    const where: Prisma.SamplingRecordWhereInput = {
      tenantId,
    };

    if (actor.role === Role.FARM_USER) {
      if (!actor.farmerId) {
        const error = new Error("Farmer account is not associated with a farmer profile");
        (error as any).statusCode = 403;
        throw error;
      }
      where.farmerId = actor.farmerId;
    } else if (query.farmerId) {
      where.farmerId = query.farmerId;
    }

    if (query.pondId) {
      where.pondId = query.pondId;
    }

    if (query.date) {
      const d = new Date(query.date);
      d.setUTCHours(0, 0, 0, 0);
      where.date = d;
    } else if (query.startDate || query.endDate) {
      where.date = {};
      if (query.startDate) {
        const sd = new Date(query.startDate);
        sd.setUTCHours(0, 0, 0, 0);
        where.date.gte = sd;
      }
      if (query.endDate) {
        const ed = new Date(query.endDate);
        ed.setUTCHours(0, 0, 0, 0);
        where.date.lte = ed;
      }
    }

    const [records, total] = await Promise.all([
      prisma.samplingRecord.findMany({
        where,
        include: {
          pond: true,
        },
        orderBy: [{ date: "desc" }, { edited: "desc" }],
        skip,
        take: limit,
      }),
      prisma.samplingRecord.count({ where }),
    ]);

    return {
      data: records.map(formatSamplingRecord),
      total,
      page,
      limit,
    };
  }

  /**
   * Get single Sampling record by ID.
   */
  async getSamplingRecordById(
    recordId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<SamplingRecordDTO> {
    const record = await prisma.samplingRecord.findFirst({
      where: {
        id: recordId,
        tenantId,
      },
      include: {
        pond: true,
      },
    });

    if (!record) {
      const error = new Error("Sampling record not found");
      (error as any).statusCode = 404;
      throw error;
    }

    if (actor.role === Role.FARM_USER && record.farmerId !== actor.farmerId) {
      const error = new Error("Access denied: You cannot access sampling records outside your assigned farmer profile");
      (error as any).statusCode = 403;
      throw error;
    }

    return formatSamplingRecord(record);
  }
}

export const samplingService = new SamplingService();
