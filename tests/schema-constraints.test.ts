import { describe, it, expect, afterAll } from "vitest";
import { Role, ConfigType, AuditAction } from "@prisma/client";
import { prisma } from "../src/database/prisma.js";
import { TENANT_1_ID, TENANT_1_OWNER_ID } from "../prisma/seed.js";

describe("PostgreSQL Schema & Custom SQL Constraint Verification", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("1. uq_one_tenant_owner_per_tenant: rejects second owner in the same tenant", async () => {
    const testUsername = "second_owner_test_" + Date.now();
    await expect(
      prisma.user.create({
        data: {
          tenantId: TENANT_1_ID,
          role: Role.MASTER,
          name: "Second Owner",
          username: testUsername,
          passwordHash: "hash",
          isTenantOwner: true,
        },
      })
    ).rejects.toThrow();
  });

  it("2. chk_assignment_single_target: rejects configuration assignment with both farmer and pond", async () => {
    const farmer = await prisma.farmer.findFirst({ where: { tenantId: TENANT_1_ID } });
    const pond = await prisma.pond.findFirst({ where: { tenantId: TENANT_1_ID } });
    const config = await prisma.configuration.findFirst({ where: { tenantId: TENANT_1_ID } });

    expect(farmer).toBeDefined();
    expect(pond).toBeDefined();
    expect(config).toBeDefined();

    // Both farmer and pond specified -> should fail CHECK constraint
    await expect(
      prisma.configurationAssignment.create({
        data: {
          tenantId: TENANT_1_ID,
          configurationId: config!.id,
          farmerId: farmer!.id,
          pondId: pond!.id,
        },
      })
    ).rejects.toThrow();

    // Neither farmer nor pond specified -> should fail CHECK constraint
    await expect(
      prisma.configurationAssignment.create({
        data: {
          tenantId: TENANT_1_ID,
          configurationId: config!.id,
        },
      })
    ).rejects.toThrow();
  });

  it("3. uq_config_farmer_assignment: rejects duplicate farmer assignment for the same configuration", async () => {
    const farmer = await prisma.farmer.findFirst({ where: { tenantId: TENANT_1_ID } });
    const config = await prisma.configuration.findFirst({ where: { tenantId: TENANT_1_ID } });

    // First assignment should succeed
    const first = await prisma.configurationAssignment.create({
      data: {
        tenantId: TENANT_1_ID,
        configurationId: config!.id,
        farmerId: farmer!.id,
      },
    });

    try {
      // Duplicate should fail unique index
      await expect(
        prisma.configurationAssignment.create({
          data: {
            tenantId: TENANT_1_ID,
            configurationId: config!.id,
            farmerId: farmer!.id,
          },
        })
      ).rejects.toThrow();
    } finally {
      // Clean up
      await prisma.configurationAssignment.delete({ where: { id: first.id } });
    }
  });

  it("4. chk_selection_pond_requires_farm: rejects pond selection when farm is null", async () => {
    const pond = await prisma.pond.findFirst({ where: { tenantId: TENANT_1_ID } });
    const newFarmerUser = await prisma.user.create({
      data: {
        tenantId: TENANT_1_ID,
        role: Role.FARM_USER,
        name: "Test Farmer",
        username: "test_farmer_" + Date.now(),
        passwordHash: "hash",
      },
    });

    const newFarmer = await prisma.farmer.create({
      data: {
        id: crypto.randomUUID(),
        userId: newFarmerUser.id,
        tenantId: TENANT_1_ID,
      },
    });

    try {
      // Direct SQL to bypass foreign key and trigger check constraint
      await expect(
        prisma.$executeRawUnsafe(
          `INSERT INTO farmer_selections (farmer_id, farm_id, pond_id, updated_at) VALUES ('${newFarmer.id}', NULL, '${pond!.id}', NOW())`
        )
      ).rejects.toThrow();
    } finally {
      await prisma.farmer.delete({ where: { id: newFarmer.id } });
      await prisma.user.delete({ where: { id: newFarmerUser.id } });
    }
  });

  it("5. chk_audit_actor_pair: rejects audit record when only one of actor_user_id / actor_tenant_id is provided", async () => {
    const dummyEntityId = crypto.randomUUID();

    // actor_user_id provided but actor_tenant_id is NULL
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO audit_logs (id, tenant_id, actor_tenant_id, actor_user_id, editor, entity, entity_id, action, timestamp)
         VALUES ('${crypto.randomUUID()}', '${TENANT_1_ID}', NULL, '${TENANT_1_OWNER_ID}', 'Editor', 'User', '${dummyEntityId}', 'UPDATE', NOW())`
      )
    ).rejects.toThrow();

    // actor_tenant_id provided but actor_user_id is NULL
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO audit_logs (id, tenant_id, actor_tenant_id, actor_user_id, editor, entity, entity_id, action, timestamp)
         VALUES ('${crypto.randomUUID()}', '${TENANT_1_ID}', '${TENANT_1_ID}', NULL, 'Editor', 'User', '${dummyEntityId}', 'UPDATE', NOW())`
      )
    ).rejects.toThrow();

    // Both NULL (automated system event) should succeed
    const automatedAuditId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO audit_logs (id, tenant_id, actor_tenant_id, actor_user_id, editor, entity, entity_id, action, timestamp)
       VALUES ('${automatedAuditId}', '${TENANT_1_ID}', NULL, NULL, 'System', 'Product', '${dummyEntityId}', 'CREATE', NOW())`
    );

    await prisma.$executeRawUnsafe(`DELETE FROM audit_logs WHERE id = '${automatedAuditId}'`);
  });
});
