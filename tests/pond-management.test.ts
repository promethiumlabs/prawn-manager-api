import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Checkpoint 3 — Pond Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let raviFarmerId: string;
  let raviFarmId: string;
  let sureshFarmerId: string;
  let sureshFarmId: string;
  let createdPondId: string;

  beforeAll(async () => {
    // Login as MASTER
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;

    // Login as FARM_USER (ravi)
    const farmUserRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    expect(farmUserRes.status).toBe(200);
    farmUserToken = farmUserRes.body.accessToken;

    // Get Ravi's farmer & farm
    const raviUser = await prisma.user.findFirst({
      where: { username: "ravi" },
      include: { farmer: { include: { farms: true } } },
    });
    raviFarmerId = raviUser!.farmer!.id;
    raviFarmId = raviUser!.farmer!.farms[0]!.id;

    // Get Suresh's farmer & farm
    const sureshUser = await prisma.user.findFirst({
      where: { username: "suresh" },
      include: { farmer: { include: { farms: true } } },
    });
    sureshFarmerId = sureshUser!.farmer!.id;
    sureshFarmId = sureshUser!.farmer!.farms[0]!.id;
  });

  describe("POST /api/v1/ponds (Create Pond)", () => {
    it("creates a pond with valid farmer and farm hierarchy verification by MASTER", async () => {
      const res = await request(app)
        .post("/api/v1/ponds")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: raviFarmerId,
          farmId: raviFarmId,
          number: "P-101",
          wsa: 1.5,
          stocking: 100000,
          density: 66.67,
          stockingDate: "2026-02-01",
          waterSource: "Creek",
          waterOther: "",
          salinity: "12 ppt",
          soil: "Clay Loam",
          soilOther: "",
          preparation: { plowing: true, liming: true },
          waterPreparation: { bleaching: true, fertilization: true },
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(res.body.farmId).toBe(raviFarmId);
      expect(res.body.number).toBe("P-101");
      expect(res.body.wsa).toBe(1.5);
      expect(res.body.stocking).toBe(100000);
      expect(res.body.density).toBe(66.67);
      expect(res.body.stockingDate).toBe("2026-02-01");

      createdPondId = res.body.id;

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Pond", entityId: createdPondId, action: "CREATE" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("strictly rejects FARM_USER creating a pond (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/ponds")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          farmerId: raviFarmerId,
          farmId: raviFarmId,
          number: "P-FARMER-ATTEMPT",
          wsa: 1.0,
          stocking: 50000,
          density: 50,
          stockingDate: "2026-02-01",
          waterSource: "Borewell",
          salinity: "10 ppt",
          soil: "Sandy",
        });

      expect(res.status).toBe(403);
    });

    it("rejects pond creation when farm does NOT belong to the specified farmer (400 Bad Request)", async () => {
      // Trying to attach Ravi's farmer ID to Suresh's farm ID
      const res = await request(app)
        .post("/api/v1/ponds")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: raviFarmerId,
          farmId: sureshFarmId, // Mismatched!
          number: "P-MISMATCH",
          wsa: 1.0,
          stocking: 50000,
          density: 50,
          stockingDate: "2026-02-01",
          waterSource: "Borewell",
          salinity: "10 ppt",
          soil: "Sandy",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("does not match the owning farmer");
    });
  });

  describe("GET /api/v1/ponds (List Ponds)", () => {
    it("allows MASTER to filter ponds by farmId and farmerId", async () => {
      const res = await request(app)
        .get(`/api/v1/ponds?farmId=${raviFarmId}&farmerId=${raviFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      for (const p of res.body.data) {
        expect(p.farmId).toBe(raviFarmId);
        expect(p.farmerId).toBe(raviFarmerId);
        expect(p.tenantId).toBe(tenant1Id);
      }
    });

    it("restricts FARM_USER to viewing only ponds on their own farms", async () => {
      const res = await request(app)
        .get("/api/v1/ponds")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      for (const p of res.body.data) {
        expect(p.farmerId).toBe(raviFarmerId);
      }
    });
  });

  describe("PUT /api/v1/ponds/:id (Update Pond)", () => {
    it("updates pond metrics while preventing alteration of farmId or farmerId by MASTER", async () => {
      const res = await request(app)
        .put(`/api/v1/ponds/${createdPondId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          number: "P-101-REVISED",
          stocking: 110000,
          density: 73.33,
          salinity: "14 ppt",
        });

      expect(res.status).toBe(200);
      expect(res.body.number).toBe("P-101-REVISED");
      expect(res.body.stocking).toBe(110000);
      expect(res.body.density).toBe(73.33);
      expect(res.body.salinity).toBe("14 ppt");
      expect(res.body.farmId).toBe(raviFarmId);
      expect(res.body.farmerId).toBe(raviFarmerId);

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Pond", entityId: createdPondId, action: "UPDATE" },
        orderBy: { timestamp: "desc" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("strictly prevents FARM_USER from updating any pond (403 Forbidden)", async () => {
      const res = await request(app)
        .put(`/api/v1/ponds/${createdPondId}`)
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({ salinity: "99 ppt" });

      expect(res.status).toBe(403);
    });
  });

  describe("DELETE /api/v1/ponds/:id (Soft Deletion)", () => {
    it("strictly prevents FARM_USER from deleting any pond (403 Forbidden)", async () => {
      const res = await request(app)
        .delete(`/api/v1/ponds/${createdPondId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(403);
    });

    it("soft-deletes pond and records audit log by MASTER", async () => {
      const res = await request(app)
        .delete(`/api/v1/ponds/${createdPondId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain("deleted");

      const dbPond = await prisma.pond.findUnique({
        where: { id: createdPondId },
      });
      expect(dbPond?.deletedAt).not.toBeNull();

      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Pond", entityId: createdPondId, action: "DELETE" },
      });
      expect(auditLog).not.toBeNull();

      // Repeated deletion of already deleted pond returns 404 (does not duplicate audit logs)
      const repeatRes = await request(app)
        .delete(`/api/v1/ponds/${createdPondId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(repeatRes.status).toBe(404);
    });
  });
});
