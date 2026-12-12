import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Checkpoint 3 — Farm Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let raviFarmerId: string;
  let createdFarmId: string;

  beforeAll(async () => {
    // Login as MASTER
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    masterToken = masterRes.body.accessToken;

    // Login as FARM_USER (ravi)
    const farmUserRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    farmUserToken = farmUserRes.body.accessToken;

    const raviUser = await prisma.user.findFirst({
      where: { username: "ravi" },
      include: { farmer: true },
    });
    raviFarmerId = raviUser!.farmer!.id;
  });

  describe("POST /api/v1/farms (Create Farm)", () => {
    it("creates a farm under an existing active farmer by MASTER", async () => {
      const res = await request(app)
        .post("/api/v1/farms")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: raviFarmerId,
          name: "East Coast Hatchery Farm",
          location: "Nellore Sector 4",
          owner: "Ravi Kumar",
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(res.body.tenantId).toBe(tenant1Id);
      expect(res.body.name).toBe("East Coast Hatchery Farm");
      expect(res.body.location).toBe("Nellore Sector 4");
      expect(res.body.owner).toBe("Ravi Kumar");

      createdFarmId = res.body.id;

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Farm", entityId: createdFarmId, action: "CREATE" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("strictly rejects FARM_USER creating a farm (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/farms")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          farmerId: raviFarmerId,
          name: "Ravi's Personal Aqua Farm",
          location: "Nellore Coastal Line",
          owner: "Ravi Kumar",
        });

      expect(res.status).toBe(403);
    });

    it("rejects farm creation for non-existent farmer ID (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/api/v1/farms")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: "00000000-0000-0000-0000-000000000099",
          name: "Ghost Farm",
          location: "Nowhere",
          owner: "No One",
        });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/v1/farms (List Farms)", () => {
    it("lists all farms in the tenant for MASTER with farmer filter support", async () => {
      const res = await request(app)
        .get(`/api/v1/farms?farmerId=${raviFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      for (const f of res.body.data) {
        expect(f.farmerId).toBe(raviFarmerId);
        expect(f.tenantId).toBe(tenant1Id);
      }
    });

    it("restricts FARM_USER to listing only their own farms", async () => {
      const res = await request(app)
        .get("/api/v1/farms")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      for (const f of res.body.data) {
        expect(f.farmerId).toBe(raviFarmerId);
      }
    });
  });

  describe("PUT /api/v1/farms/:id (Update Farm)", () => {
    it("updates farm details while strictly preserving farmer ownership by MASTER", async () => {
      const res = await request(app)
        .put(`/api/v1/farms/${createdFarmId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Renamed East Coast Farm",
          location: "Updated Location",
          owner: "Ravi K.",
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Renamed East Coast Farm");
      expect(res.body.location).toBe("Updated Location");
      expect(res.body.farmerId).toBe(raviFarmerId); // unchanged
    });

    it("strictly prevents FARM_USER from updating any farm (403 Forbidden)", async () => {
      const res = await request(app)
        .put(`/api/v1/farms/${createdFarmId}`)
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({ name: "Malicious Farmer Update" });

      expect(res.status).toBe(403);
    });
  });

  describe("DELETE /api/v1/farms/:id (Soft Deletion, Cascade & Individual Pond Audit)", () => {
    it("strictly prevents FARM_USER from deleting a farm (403 Forbidden)", async () => {
      const res = await request(app)
        .delete(`/api/v1/farms/${createdFarmId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(403);
    });

    it("soft-deletes farm and cascades soft deletion to its active child ponds with individual audit records", async () => {
      // Create two ponds under this farm first
      const pond1 = await prisma.pond.create({
        data: {
          tenantId: tenant1Id,
          farmerId: raviFarmerId,
          farmId: createdFarmId,
          number: "P-CASCADE-1",
          wsa: 1.25,
          stocking: 60000,
          density: 48,
          stockingDate: new Date("2026-01-10"),
          waterSource: "Borewell",
          salinity: "15 ppt",
          soil: "Sandy Clay",
        },
      });

      const pond2 = await prisma.pond.create({
        data: {
          tenantId: tenant1Id,
          farmerId: raviFarmerId,
          farmId: createdFarmId,
          number: "P-CASCADE-2",
          wsa: 1.5,
          stocking: 75000,
          density: 50,
          stockingDate: new Date("2026-01-10"),
          waterSource: "Creek",
          salinity: "16 ppt",
          soil: "Clay Loam",
        },
      });

      const res = await request(app)
        .delete(`/api/v1/farms/${createdFarmId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain("deleted");

      // Verify DB soft-delete on farm
      const dbFarm = await prisma.farm.findUnique({
        where: { id: createdFarmId },
      });
      expect(dbFarm?.deletedAt).not.toBeNull();

      // Verify DB cascade soft-delete on both child ponds
      const dbPond1 = await prisma.pond.findUnique({ where: { id: pond1.id } });
      const dbPond2 = await prisma.pond.findUnique({ where: { id: pond2.id } });
      expect(dbPond1?.deletedAt).not.toBeNull();
      expect(dbPond2?.deletedAt).not.toBeNull();

      // Verify individual audit log for the farm
      const farmAudit = await prisma.auditLog.findFirst({
        where: { entity: "Farm", entityId: createdFarmId, action: "DELETE" },
      });
      expect(farmAudit).not.toBeNull();

      // Verify individual audit logs for each cascaded pond
      const pond1Audit = await prisma.auditLog.findFirst({
        where: { entity: "Pond", entityId: pond1.id, action: "DELETE" },
      });
      const pond2Audit = await prisma.auditLog.findFirst({
        where: { entity: "Pond", entityId: pond2.id, action: "DELETE" },
      });
      expect(pond1Audit).not.toBeNull();
      expect(pond2Audit).not.toBeNull();

      // Repeated deletion of already deleted farm returns 404 (does not duplicate audit logs)
      const repeatRes = await request(app)
        .delete(`/api/v1/farms/${createdFarmId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(repeatRes.status).toBe(404);
    });
  });
});
