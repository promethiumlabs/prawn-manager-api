import argon2 from "argon2";
import { AuditAction, Role } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type {
  CreateTenantWithMasterInput,
  UpdateTenantWithMasterInput,
} from "./tenant.schema.js";
import type { TenantMasterDTO } from "./tenant.types.js";

const PLATFORM_TENANT_ID = "00000000-0000-0000-0000-000000000000";

export class TenantService {
  async listTenantsWithMasters(): Promise<{ data: TenantMasterDTO[]; total: number }> {
    const tenants = await prisma.tenant.findMany({
      where: {
        id: { not: PLATFORM_TENANT_ID },
      },
      include: {
        users: {
          where: {
            role: Role.MASTER,
            isTenantOwner: true,
            deletedAt: null,
          },
          take: 1,
        },
        _count: {
          select: {
            farmers: { where: { deletedAt: null } },
          },
        },
      },
      orderBy: { created: "desc" },
    });

    const data: TenantMasterDTO[] = tenants
      .filter((t) => t.users.length > 0)
      .map((t) => {
        const master = t.users[0]!;
        return {
          id: master.id,
          tenantId: t.id,
          tenantName: t.name,
          role: "MASTER",
          name: master.name,
          username: master.username,
          active: t.active && master.active,
          created: t.created.toISOString().slice(0, 10),
          farmersCount: t._count.farmers,
        };
      });

    return { data, total: data.length };
  }

  async createTenantWithMaster(
    actor: AuthenticatedUser,
    input: CreateTenantWithMasterInput
  ): Promise<TenantMasterDTO> {
    if (actor.role !== Role.SUPER_ADMIN) {
      throw { statusCode: 403, message: "Only SUPER_ADMIN can create tenants and master accounts" };
    }

    const existingUser = await prisma.user.findUnique({
      where: { username: input.username },
    });
    if (existingUser) {
      throw { statusCode: 409, message: "Username already exists" };
    }

    const passwordHash = await argon2.hash(input.password);
    const tenantName = input.tenantName?.trim() || `${input.name} Aquaculture`;

    return prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: tenantName,
          active: input.active,
        },
      });

      const master = await tx.user.create({
        data: {
          tenantId: tenant.id,
          role: Role.MASTER,
          name: input.name,
          username: input.username,
          passwordHash,
          active: input.active,
          isTenantOwner: true,
        },
      });

      await recordAudit(tx, {
        tenantId: tenant.id,
        actor,
        entity: "Tenant",
        entityId: tenant.id,
        action: AuditAction.CREATE,
        after: {
          tenantId: tenant.id,
          tenantName: tenant.name,
          masterId: master.id,
          masterUsername: master.username,
        },
      });

      return {
        id: master.id,
        tenantId: tenant.id,
        tenantName: tenant.name,
        role: "MASTER",
        name: master.name,
        username: master.username,
        active: tenant.active && master.active,
        created: tenant.created.toISOString().slice(0, 10),
        farmersCount: 0,
      };
    });
  }

  async updateTenantWithMaster(
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateTenantWithMasterInput
  ): Promise<TenantMasterDTO> {
    if (actor.role !== Role.SUPER_ADMIN) {
      throw { statusCode: 403, message: "Only SUPER_ADMIN can update tenants and master accounts" };
    }

    if (tenantId === PLATFORM_TENANT_ID) {
      throw { statusCode: 403, message: "Cannot modify platform administration tenant" };
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        users: {
          where: { role: Role.MASTER, isTenantOwner: true, deletedAt: null },
          take: 1,
        },
        _count: {
          select: { farmers: { where: { deletedAt: null } } },
        },
      },
    });

    if (!tenant || tenant.users.length === 0) {
      throw { statusCode: 404, message: "Tenant or master account not found" };
    }

    const master = tenant.users[0]!;
    const passwordHash = input.password ? await argon2.hash(input.password) : undefined;

    return prisma.$transaction(async (tx) => {
      const updatedTenant = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          name: input.tenantName ?? tenant.name,
          active: input.active ?? tenant.active,
        },
      });

      const updatedMaster = await tx.user.update({
        where: { id: master.id },
        data: {
          name: input.name ?? master.name,
          active: input.active ?? master.active,
          ...(passwordHash ? { passwordHash, tokenVersion: { increment: 1 } } : {}),
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Tenant",
        entityId: tenantId,
        action: AuditAction.UPDATE,
        before: { tenantName: tenant.name, masterName: master.name, active: tenant.active },
        after: {
          tenantName: updatedTenant.name,
          masterName: updatedMaster.name,
          active: updatedTenant.active,
        },
      });

      return {
        id: updatedMaster.id,
        tenantId: updatedTenant.id,
        tenantName: updatedTenant.name,
        role: "MASTER",
        name: updatedMaster.name,
        username: updatedMaster.username,
        active: updatedTenant.active && updatedMaster.active,
        created: updatedTenant.created.toISOString().slice(0, 10),
        farmersCount: tenant._count.farmers,
      };
    });
  }
}

export const tenantService = new TenantService();
