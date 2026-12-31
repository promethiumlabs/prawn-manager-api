import { AuditAction, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";

export interface CreateAuditLogParams {
  tenantId: string;
  actor: AuthenticatedUser;
  entity: "Tenant" | "Farmer" | "Farm" | "Pond" | "FarmerSelection" | "Configuration" | "ConfigurationAssignment" | "Product" | "StockMovement" | "FeedRecord" | "TrayRecord" | "SamplingRecord" | "Expense" | "ExpenseCategory";
  entityId: string;
  action: AuditAction;
  before?: unknown;
  after?: unknown;
}

export function sanitizeAuditData(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const copy = JSON.parse(JSON.stringify(data));
  const sensitiveKeys = ["password", "passwordhash", "token", "tokenhash", "refreshtoken", "accesstoken"];
  const clean = (obj: any) => {
    if (!obj || typeof obj !== "object") return;
    for (const key of Object.keys(obj)) {
      if (sensitiveKeys.some((s) => key.toLowerCase().includes(s))) {
        delete obj[key];
      } else if (typeof obj[key] === "object") {
        clean(obj[key]);
      }
    }
  };
  clean(copy);
  return copy;
}

export async function recordAudit(
  txOrParams: Prisma.TransactionClient | typeof prisma | CreateAuditLogParams,
  maybeParams?: CreateAuditLogParams
): Promise<void> {
  const tx = maybeParams ? (txOrParams as Prisma.TransactionClient | typeof prisma) : prisma;
  const params = maybeParams ? maybeParams : (txOrParams as CreateAuditLogParams);

  const isSuperAdmin = params.actor.role === "SUPER_ADMIN";
  const actorTenantId = isSuperAdmin ? null : params.actor.tenantId;
  const actorUserId = isSuperAdmin ? null : params.actor.id;

  await tx.auditLog.create({
    data: {
      tenantId: params.tenantId,
      actorTenantId,
      actorUserId,
      editor: params.actor.name,
      entity: params.entity,
      entityId: params.entityId,
      action: params.action,
      before: params.before !== undefined ? (sanitizeAuditData(params.before) as Prisma.InputJsonValue) : Prisma.JsonNull,
      after: params.after !== undefined ? (sanitizeAuditData(params.after) as Prisma.InputJsonValue) : Prisma.JsonNull,
      timestamp: new Date(),
    },
  });
}
