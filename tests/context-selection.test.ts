import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { PLATFORM_TENANT_ID } from "../src/modules/auth/auth.types.js";

describe("Checkpoint 3 — Context & Selection Integration Tests", () => {
  let superAdminToken: string;
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let raviFarmerId: string;
  let raviFarms: any[];
  let sureshFarmerId: string;
  let singleFarmFarmerId: string;

  beforeAll(async () => {
    // 1. Login Super Admin
    const superAdminRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "admin", password: "admin123" });
    expect(superAdminRes.status).toBe(200);
    superAdminToken = superAdminRes.body.accessToken;

    // 2. Login as MASTER
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;

    // 3. Login as FARM_USER (ravi)
    const farmUserRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    expect(farmUserRes.status).toBe(200);
    farmUserToken = farmUserRes.body.accessToken;

    // Get Ravi's farmer & farms
    const raviUser = await prisma.user.findFirst({
      where: { username: "ravi" },
      include: { farmer: { include: { farms: { include: { ponds: true } } } } },
    });
    raviFarmerId = raviUser!.farmer!.id;
    raviFarms = raviUser!.farmer!.farms;

    // Get Suresh's farmer
    const sureshUser = await prisma.user.findFirst({
      where: { username: "suresh" },
      include: { farmer: true },
    });
    sureshFarmerId = sureshUser!.farmer!.id;

    // Identify a farmer with 1 farm for auto-selection testing
    const venkateshUser = await prisma.user.findFirst({
      where: { username: "venkatesh" },
      include: { farmer: { include: { farms: { include: { ponds: true } } } } },
    });
    singleFarmFarmerId = venkateshUser!.farmer!.id;
  });

  describe("GET /api/v1/context/selection", () => {
    it("returns current selection context and available options for FARM_USER", async () => {
      const res = await request(app)
        .get("/api/v1/context/selection")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(Array.isArray(res.body.availableFarms)).toBe(true);
      expect(res.body.availableFarms.length).toBeGreaterThanOrEqual(1);
    });

    it("automatically selects the only farm and pond when single option exists", async () => {
      // Ensure farm has exactly 1 active pond
      const vFarms = await prisma.farm.findMany({
        where: { farmerId: singleFarmFarmerId, deletedAt: null },
        include: { ponds: { where: { deletedAt: null } } },
      });
      if (vFarms[0]?.ponds && vFarms[0].ponds.length > 1) {
        for (let i = 1; i < vFarms[0].ponds.length; i++) {
          await prisma.pond.update({
            where: { id: vFarms[0].ponds[i]!.id },
            data: { deletedAt: new Date() },
          });
        }
      }

      // Clear selection for singleFarmFarmer
      await prisma.farmerSelection.deleteMany({
        where: { farmerId: singleFarmFarmerId },
      });

      const res = await request(app)
        .get(`/api/v1/context/selection?farmerId=${singleFarmFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.farmerId).toBe(singleFarmFarmerId);
      expect(res.body.farmId).not.toBeNull();
      expect(res.body.pondId).not.toBeNull();

      // Restore soft deleted ponds
      await prisma.pond.updateMany({
        where: { farmerId: singleFarmFarmerId },
        data: { deletedAt: null },
      });

      // Verify that the auto-selection was persisted in DB
      const dbSelection = await prisma.farmerSelection.findUnique({
        where: { farmerId: singleFarmFarmerId },
      });
      expect(dbSelection?.farmId).toBe(res.body.farmId);
      expect(dbSelection?.pondId).toBe(res.body.pondId);
    });

    it("SUPER_ADMIN can query customer tenant context with explicit tenantId", async () => {
      const res = await request(app)
        .get(`/api/v1/context/selection?tenantId=${tenant1Id}&farmerId=${raviFarmerId}`)
        .set("Authorization", `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.farmerId).toBe(raviFarmerId);
    });

    it("SUPER_ADMIN cannot use PLATFORM_TENANT_ID as an operational customer tenant (400 Bad Request)", async () => {
      const res = await request(app)
        .get(`/api/v1/context/selection?tenantId=${PLATFORM_TENANT_ID}`)
        .set("Authorization", `Bearer ${superAdminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Platform administration tenant cannot be used");
    });

    it("MASTER cannot query context in another tenant (403 Forbidden)", async () => {
      const otherTenantId = "22222222-2222-2222-2222-222222222222";
      const res = await request(app)
        .get(`/api/v1/context/selection?tenantId=${otherTenantId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe("PUT /api/v1/context/selection (Update Selection)", () => {
    it("successfully updates farm and pond selection for FARM_USER", async () => {
      const activePond = await prisma.pond.findFirst({
        where: {
          farmerId: raviFarmerId,
          deletedAt: null,
        },
        include: { farm: true },
      });
      expect(activePond).not.toBeNull();
      const targetFarm = activePond!.farm;
      const targetPond = activePond!;

      const res = await request(app)
        .put("/api/v1/context/selection")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          farmId: targetFarm.id,
          pondId: targetPond.id,
          lastDate: "2026-03-01",
        });

      expect(res.status).toBe(200);
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(res.body.farmId).toBe(targetFarm.id);
      expect(res.body.pondId).toBe(targetPond.id);
      expect(res.body.lastDate).toBe("2026-03-01");

      // Verify persistence in DB
      const dbSelection = await prisma.farmerSelection.findUnique({
        where: { farmerId: raviFarmerId },
      });
      expect(dbSelection?.farmId).toBe(targetFarm.id);
      expect(dbSelection?.pondId).toBe(targetPond.id);

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "FarmerSelection", entityId: raviFarmerId, action: "UPDATE" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("rejects pond selection that does not belong to the selected farm (400 Bad Request)", async () => {
      const farmA = raviFarms[0]!;
      const otherPond = await prisma.pond.findFirst({
        where: { farmId: { not: farmA.id } },
      });

      if (otherPond) {
        const res = await request(app)
          .put("/api/v1/context/selection")
          .set("Authorization", `Bearer ${farmUserToken}`)
          .send({
            farmId: farmA.id,
            pondId: otherPond.id, // Mismatched pond/farm combination
          });

        expect(res.status).toBe(400);
        expect(res.body.message).toContain("does not belong");
      }
    });

    it("prevents FARM_USER from modifying another farmer's context (403 Forbidden)", async () => {
      const res = await request(app)
        .put("/api/v1/context/selection")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          farmerId: sureshFarmerId, // Intrusion attempt
          farmId: null,
          pondId: null,
        });

      expect(res.status).toBe(403);
    });

    it("MASTER cannot update selection for a farmer outside their tenant (404/403)", async () => {
      // Find or create farmer in another tenant
      const otherTenant = await prisma.tenant.upsert({
        where: { id: "22222222-2222-2222-2222-222222222222" },
        update: {},
        create: { id: "22222222-2222-2222-2222-222222222222", name: "Other Tenant", active: true },
      });

      const passwordHash = await argon2.hash("farmerpass123");
      const otherUser = await prisma.user.upsert({
        where: { username: "other_farmer_ext" },
        update: { passwordHash },
        create: {
          tenantId: otherTenant.id,
          role: "FARM_USER",
          name: "Other Farmer",
          username: "other_farmer_ext",
          passwordHash,
          active: true,
        },
      });

      const otherFarmer = await prisma.farmer.upsert({
        where: { userId: otherUser.id },
        update: {},
        create: {
          tenantId: otherTenant.id,
          userId: otherUser.id,
        },
      });

      const res = await request(app)
        .put("/api/v1/context/selection")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: otherFarmer.id, // belongs to tenant 2
          farmId: null,
          pondId: null,
        });

      expect([403, 404]).toContain(res.status);
    });
  });

  afterAll(async () => {
    await prisma.farmerSelection.deleteMany({
      where: { farmer: { user: { username: "other_farmer_ext" } } },
    });
    await prisma.farmer.deleteMany({
      where: { user: { username: "other_farmer_ext" } },
    });
    await prisma.user.deleteMany({
      where: { username: "other_farmer_ext" },
    });
    await prisma.$disconnect();
  });
});
