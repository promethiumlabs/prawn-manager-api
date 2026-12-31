import { AuditAction, Prisma, ConfigType, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { sumFeed, calculateDoc } from "../../shared/calculations.js";
import type {
  SaveFeedRecordInput,
  ListFeedRecordsQuery,
} from "./feed.schema.js";
import type { FeedRecordDTO } from "./feed.types.js";

export { sumFeed, calculateDoc };

function formatDateToIsoString(d: Date): string {
  return d.toISOString().split("T")[0]!;
}

export class FeedService {
  /**
   * Save (create or update) Feed record for a pond and operational date.
   * Enforces composite tenant/farmer/pond hierarchy, applicable configuration validation,
   * unique pond/date constraint, preserving ID on update, and structured audit logs.
   */
  async saveFeedRecord(
    tenantId: string,
    actor: AuthenticatedUser,
    input: SaveFeedRecordInput
  ): Promise<FeedRecordDTO> {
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
          const error = new Error("Access denied: You can only record feed for your assigned farmer ponds");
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

      // 3. Validate feedCodeId if provided
      if (input.feedCodeId) {
        const feedCodeConfig = await tx.configuration.findFirst({
          where: {
            id: input.feedCodeId,
            tenantId,
            type: ConfigType.FEED_CODE,
            active: true,
          },
          include: {
            assignments: true,
          },
        });

        if (!feedCodeConfig) {
          const error = new Error("Specified feed code configuration not found or inactive in tenant");
          (error as any).statusCode = 400;
          throw error;
        }

        // Verify assignment applicability:
        // Must have no assignments (global default), OR be assigned to this pond, OR assigned to this farmer
        if (feedCodeConfig.assignments.length > 0) {
          const isApplicable = feedCodeConfig.assignments.some(
            (a) => a.pondId === pond.id || a.farmerId === farmerId
          );
          if (!isApplicable) {
            const error = new Error("Specified feed code configuration is not assigned or applicable to this pond/farmer");
            (error as any).statusCode = 400;
            throw error;
          }
        }
      }

      // 4. Lock on pond row to serialize concurrent writes for the same pond
      await tx.$queryRaw`SELECT id FROM ponds WHERE id = ${pond.id}::uuid FOR UPDATE`;

      // Check for existing Feed record for this pond and date (composite unique constraint)
      const existing = await tx.feedRecord.findUnique({
        where: {
          feed_pond_date_unique: {
            pondId: pond.id,
            date: recordDate,
          },
        },
        include: {
          feedCode: true,
        },
      });

      // Retain unchanged legacy values while validating every newly linked application.
      const previousApplications = Array.isArray(existing?.applications) ? existing.applications : [];
      const addedApplications = [...new Set(input.applications?.filter((id) => !previousApplications.includes(id)))];
      if (addedApplications.length) {
        const forbidden = { statusCode: 400, message: "An application is unavailable for this pond" };
        if (!z.array(z.string().uuid()).safeParse(addedApplications).success) throw forbidden;
        const applicable = await tx.configuration.count({
          where: {
            tenantId, id: { in: addedApplications }, type: ConfigType.APPLICATION, active: true,
            OR: [{ assignments: { none: {} } }, { assignments: { some: { OR: [{ pondId: pond.id }, { farmerId }] } } }],
          },
        });
        if (applicable !== addedApplications.length) throw forbidden;
      }

      let savedRecord;
      let action: AuditAction;

      if (existing) {
        // Update existing record, preserving record ID
        savedRecord = await tx.feedRecord.update({
          where: { id: existing.id },
          data: {
            quantities: input.quantities as Prisma.InputJsonValue,
            feedCodeId: input.feedCodeId !== undefined ? input.feedCodeId : existing.feedCodeId,
            applications: (input.applications !== undefined
              ? input.applications
              : (Array.isArray(existing.applications) ? existing.applications : [])) as Prisma.InputJsonValue,
            editor: actor.name,
            edited: new Date(),
          },
          include: {
            feedCode: true,
            pond: true,
          },
        });
        action = AuditAction.UPDATE;
      } else {
        // Create new record
        savedRecord = await tx.feedRecord.create({
          data: {
            tenantId,
            farmerId,
            pondId: pond.id,
            date: recordDate,
            quantities: input.quantities as Prisma.InputJsonValue,
            feedCodeId: input.feedCodeId ?? null,
            applications: (input.applications ?? []) as Prisma.InputJsonValue,
            editor: actor.name,
          },
          include: {
            feedCode: true,
            pond: true,
          },
        });
        action = AuditAction.CREATE;
      }

      // 5. Calculate cumulative feed up to and including this date for the pond
      const allPondRecords = await tx.feedRecord.findMany({
        where: {
          tenantId,
          pondId: pond.id,
          date: { lte: recordDate },
        },
      });

      let cumulativeFeed = 0;
      for (const rec of allPondRecords) {
        cumulativeFeed += sumFeed((rec.quantities as Record<string, number>) || {});
      }

      const totalFeed = sumFeed((savedRecord.quantities as Record<string, number>) || {});
      const doc = calculateDoc(pond.stockingDate, recordDate);

      // 6. Record Audit Log
      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "FeedRecord",
        entityId: savedRecord.id,
        action,
        before: existing
          ? {
              id: existing.id,
              quantities: existing.quantities,
              feedCodeId: existing.feedCodeId,
              editor: existing.editor,
              edited: existing.edited,
            }
          : undefined,
        after: {
          id: savedRecord.id,
          quantities: savedRecord.quantities,
          feedCodeId: savedRecord.feedCodeId,
          editor: savedRecord.editor,
          edited: savedRecord.edited,
          totalFeed,
          cumulativeFeed,
        },
      });

      return {
        id: savedRecord.id,
        tenantId: savedRecord.tenantId,
        farmerId: savedRecord.farmerId,
        pondId: savedRecord.pondId,
        date: formatDateToIsoString(savedRecord.date),
        quantities: (savedRecord.quantities as Record<string, number>) || {},
        feedCodeId: savedRecord.feedCodeId,
        applications: Array.isArray(savedRecord.applications) ? (savedRecord.applications as string[]) : [],
        editor: savedRecord.editor,
        edited: savedRecord.edited,
        totalFeed,
        cumulativeFeed,
        doc,
        feedCode: savedRecord.feedCode
          ? {
              id: savedRecord.feedCode.id,
              name: savedRecord.feedCode.name,
            }
          : null,
        pond: {
          id: pond.id,
          number: pond.number,
          stockingDate: formatDateToIsoString(pond.stockingDate),
        },
      };
    });
  }

  /**
   * List Feed records with tenant scoping and FARM_USER boundary.
   */
  async listFeedRecords(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListFeedRecordsQuery
  ): Promise<{ data: FeedRecordDTO[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 50);
    const skip = (page - 1) * limit;

    const where: Prisma.FeedRecordWhereInput = {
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
      prisma.feedRecord.findMany({
        where,
        include: {
          feedCode: true,
          pond: true,
        },
        orderBy: [{ date: "desc" }, { edited: "desc" }],
        skip,
        take: limit,
      }),
      prisma.feedRecord.count({ where }),
    ]);

    // Format DTOs
    const formatted: FeedRecordDTO[] = [];
    for (const rec of records) {
      const totalFeed = sumFeed((rec.quantities as Record<string, number>) || {});
      const doc = calculateDoc(rec.pond.stockingDate, rec.date);

      formatted.push({
        id: rec.id,
        tenantId: rec.tenantId,
        farmerId: rec.farmerId,
        pondId: rec.pondId,
        date: formatDateToIsoString(rec.date),
        quantities: (rec.quantities as Record<string, number>) || {},
        feedCodeId: rec.feedCodeId,
        applications: Array.isArray(rec.applications) ? (rec.applications as string[]) : [],
        editor: rec.editor,
        edited: rec.edited,
        totalFeed,
        cumulativeFeed: 0, // List view returns record total; detailed cumulative is calculated per pond
        doc,
        feedCode: rec.feedCode
          ? {
              id: rec.feedCode.id,
              name: rec.feedCode.name,
            }
          : null,
        pond: {
          id: rec.pond.id,
          number: rec.pond.number,
          stockingDate: formatDateToIsoString(rec.pond.stockingDate),
        },
      });
    }

    return {
      data: formatted,
      total,
      page,
      limit,
    };
  }

  /**
   * Get single Feed record by ID.
   */
  async getFeedRecordById(
    recordId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<FeedRecordDTO> {
    const record = await prisma.feedRecord.findFirst({
      where: {
        id: recordId,
        tenantId,
      },
      include: {
        feedCode: true,
        pond: true,
      },
    });

    if (!record) {
      const error = new Error("Feed record not found");
      (error as any).statusCode = 404;
      throw error;
    }

    if (actor.role === Role.FARM_USER && record.farmerId !== actor.farmerId) {
      const error = new Error("Access denied: You cannot access feed records outside your assigned farmer profile");
      (error as any).statusCode = 403;
      throw error;
    }

    const allPondRecords = await prisma.feedRecord.findMany({
      where: {
        tenantId,
        pondId: record.pondId,
        date: { lte: record.date },
      },
    });

    let cumulativeFeed = 0;
    for (const rec of allPondRecords) {
      cumulativeFeed += sumFeed((rec.quantities as Record<string, number>) || {});
    }

    const totalFeed = sumFeed((record.quantities as Record<string, number>) || {});
    const doc = calculateDoc(record.pond.stockingDate, record.date);

    return {
      id: record.id,
      tenantId: record.tenantId,
      farmerId: record.farmerId,
      pondId: record.pondId,
      date: formatDateToIsoString(record.date),
      quantities: (record.quantities as Record<string, number>) || {},
      feedCodeId: record.feedCodeId,
      applications: Array.isArray(record.applications) ? (record.applications as string[]) : [],
      editor: record.editor,
      edited: record.edited,
      totalFeed,
      cumulativeFeed,
      doc,
      feedCode: record.feedCode
        ? {
            id: record.feedCode.id,
            name: record.feedCode.name,
          }
        : null,
      pond: {
        id: record.pond.id,
        number: record.pond.number,
        stockingDate: formatDateToIsoString(record.pond.stockingDate),
      },
    };
  }
}

export const feedService = new FeedService();
