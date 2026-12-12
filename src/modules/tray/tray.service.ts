import { AuditAction, Prisma, Role } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { sumTray as sumQuantities, calculateDoc } from "../../shared/calculations.js";
import type {
  SaveTrayRecordInput,
  ListTrayRecordsQuery,
} from "./tray.schema.js";
import type { TrayRecordDTO } from "./tray.types.js";

function formatDateToIsoString(d: Date): string {
  return d.toISOString().split("T")[0]!;
}

export class TrayService {
  /**
   * Save (create or update) Tray record for a pond and operational date.
   * Enforces composite tenant/farmer/pond hierarchy, unique pond/date constraint,
   * preserving ID on update, and structured audit logs.
   */
  async saveTrayRecord(
    tenantId: string,
    actor: AuthenticatedUser,
    input: SaveTrayRecordInput
  ): Promise<TrayRecordDTO> {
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
          const error = new Error("Access denied: You can only record tray data for your assigned farmer ponds");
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

      // 3. Lock on pond row to serialize concurrent writes for the same pond
      await tx.$queryRaw`SELECT id FROM ponds WHERE id = ${pond.id}::uuid FOR UPDATE`;

      // Check for existing Tray record for this pond and date (composite unique constraint)
      const existing = await tx.trayRecord.findUnique({
        where: {
          tray_pond_date_unique: {
            pondId: pond.id,
            date: recordDate,
          },
        },
      });

      let savedRecord;
      let action: AuditAction;

      if (existing) {
        // Update existing record, preserving record ID
        savedRecord = await tx.trayRecord.update({
          where: { id: existing.id },
          data: {
            quantities: input.quantities as Prisma.InputJsonValue,
            editor: actor.name,
            edited: new Date(),
          },
          include: {
            pond: true,
          },
        });
        action = AuditAction.UPDATE;
      } else {
        // Create new record
        savedRecord = await tx.trayRecord.create({
          data: {
            tenantId,
            farmerId,
            pondId: pond.id,
            date: recordDate,
            quantities: input.quantities as Prisma.InputJsonValue,
            editor: actor.name,
          },
          include: {
            pond: true,
          },
        });
        action = AuditAction.CREATE;
      }

      const totalQuantity = sumQuantities((savedRecord.quantities as Record<string, number>) || {});
      const doc = calculateDoc(pond.stockingDate, recordDate);

      // 4. Record Audit Log
      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "TrayRecord",
        entityId: savedRecord.id,
        action,
        before: existing
          ? {
              id: existing.id,
              quantities: existing.quantities,
              editor: existing.editor,
              edited: existing.edited,
            }
          : undefined,
        after: {
          id: savedRecord.id,
          quantities: savedRecord.quantities,
          editor: savedRecord.editor,
          edited: savedRecord.edited,
          totalQuantity,
        },
      });

      return {
        id: savedRecord.id,
        tenantId: savedRecord.tenantId,
        farmerId: savedRecord.farmerId,
        pondId: savedRecord.pondId,
        date: formatDateToIsoString(savedRecord.date),
        quantities: (savedRecord.quantities as Record<string, number>) || {},
        editor: savedRecord.editor,
        edited: savedRecord.edited,
        totalQuantity,
        doc,
        pond: {
          id: pond.id,
          number: pond.number,
          stockingDate: formatDateToIsoString(pond.stockingDate),
        },
      };
    });
  }

  /**
   * List Tray records with tenant scoping and FARM_USER boundary.
   */
  async listTrayRecords(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListTrayRecordsQuery
  ): Promise<{ data: TrayRecordDTO[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 50);
    const skip = (page - 1) * limit;

    const where: Prisma.TrayRecordWhereInput = {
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
      prisma.trayRecord.findMany({
        where,
        include: {
          pond: true,
        },
        orderBy: [{ date: "desc" }, { edited: "desc" }],
        skip,
        take: limit,
      }),
      prisma.trayRecord.count({ where }),
    ]);

    const formatted: TrayRecordDTO[] = records.map((rec) => {
      const totalQuantity = sumQuantities((rec.quantities as Record<string, number>) || {});
      const doc = calculateDoc(rec.pond.stockingDate, rec.date);

      return {
        id: rec.id,
        tenantId: rec.tenantId,
        farmerId: rec.farmerId,
        pondId: rec.pondId,
        date: formatDateToIsoString(rec.date),
        quantities: (rec.quantities as Record<string, number>) || {},
        editor: rec.editor,
        edited: rec.edited,
        totalQuantity,
        doc,
        pond: {
          id: rec.pond.id,
          number: rec.pond.number,
          stockingDate: formatDateToIsoString(rec.pond.stockingDate),
        },
      };
    });

    return {
      data: formatted,
      total,
      page,
      limit,
    };
  }

  /**
   * Get single Tray record by ID.
   */
  async getTrayRecordById(
    recordId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<TrayRecordDTO> {
    const record = await prisma.trayRecord.findFirst({
      where: {
        id: recordId,
        tenantId,
      },
      include: {
        pond: true,
      },
    });

    if (!record) {
      const error = new Error("Tray record not found");
      (error as any).statusCode = 404;
      throw error;
    }

    if (actor.role === Role.FARM_USER && record.farmerId !== actor.farmerId) {
      const error = new Error("Access denied: You cannot access tray records outside your assigned farmer profile");
      (error as any).statusCode = 403;
      throw error;
    }

    const totalQuantity = sumQuantities((record.quantities as Record<string, number>) || {});
    const doc = calculateDoc(record.pond.stockingDate, record.date);

    return {
      id: record.id,
      tenantId: record.tenantId,
      farmerId: record.farmerId,
      pondId: record.pondId,
      date: formatDateToIsoString(record.date),
      quantities: (record.quantities as Record<string, number>) || {},
      editor: record.editor,
      edited: record.edited,
      totalQuantity,
      doc,
      pond: {
        id: record.pond.id,
        number: record.pond.number,
        stockingDate: formatDateToIsoString(record.pond.stockingDate),
      },
    };
  }
}

export const trayService = new TrayService();
