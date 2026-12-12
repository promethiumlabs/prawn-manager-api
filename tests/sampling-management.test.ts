import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Checkpoint 6 — Sampling Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let raviFarmerId: string;
  let raviPondId: string;
  let otherPondId: string;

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

    // Retrieve Ravi's pond and another farmer's pond
    const raviUser = await prisma.user.findFirst({
      where: { username: "ravi" },
      include: { farmer: { include: { ponds: true } } },
    });
    raviFarmerId = raviUser!.farmer!.id;
    raviPondId = raviUser!.farmer!.ponds[0]!.id;

    const sureshUser = await prisma.user.findFirst({
      where: { username: "suresh" },
      include: { farmer: { include: { ponds: true } } },
    });
    otherPondId = sureshUser!.farmer!.ponds[0]!.id;
  });

  describe("Sampling Creation & Multiple Records Support", () => {
    const testDate = `2026-11-${Math.floor(Math.random() * 20 + 10)}`;
    let initialCount = 0;
    let firstRecordId: string;
    let secondRecordId: string;

    beforeAll(async () => {
      initialCount = await prisma.samplingRecord.count({
        where: {
          pondId: raviPondId,
          date: new Date(testDate),
        },
      });
    });

    it("creates a valid Sampling record with all eight fields and records audit log", async () => {
      const res = await request(app)
        .post("/api/v1/sampling")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: raviPondId,
          date: testDate,
          previous: 12.5,
          present: 15.2,
          weightGain: 2.7,
          adg: 0.385,
          sr: 82.5,
          biomass: 1254.0,
          totalFeed: 1350.0,
          fcr: 1.076,
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.pondId).toBe(raviPondId);
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(res.body.date).toBe(testDate);
      expect(res.body.previous).toBe(12.5);
      expect(res.body.present).toBe(15.2);
      expect(res.body.weightGain).toBe(2.7);
      expect(res.body.adg).toBe(0.385);
      expect(res.body.sr).toBe(82.5);
      expect(res.body.biomass).toBe(1254.0);
      expect(res.body.totalFeed).toBe(1350.0);
      expect(res.body.fcr).toBe(1.076);
      expect(res.body.doc).toBeGreaterThan(0);
      expect(res.body.editor).toBe("Ravi Kumar");

      firstRecordId = res.body.id;

      // Verify AuditLog
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entity: "SamplingRecord",
          entityId: firstRecordId,
          action: "CREATE",
        },
      });
      expect(auditLog).not.toBeNull();
      expect(auditLog?.editor).toBe("Ravi Kumar");
    });

    it("allows creating a second distinct Sampling record for the same pond and date (no overwrite)", async () => {
      const res = await request(app)
        .post("/api/v1/sampling")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: raviPondId,
          date: testDate,
          previous: 12.5,
          present: 15.8,
          weightGain: 3.3,
          adg: 0.471,
          sr: 84.0,
          biomass: 1327.2,
          totalFeed: 1350.0,
          fcr: 1.017,
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.id).not.toBe(firstRecordId); // Distinct record ID!
      expect(res.body.present).toBe(15.8);

      secondRecordId = res.body.id;

      // Both records must exist in the database for that pond and date
      const count = await prisma.samplingRecord.count({
        where: {
          pondId: raviPondId,
          date: new Date(testDate),
        },
      });
      expect(count).toBe(initialCount + 2);
    });
  });

  describe("Sampling Updates & Identity Preservation", () => {
    let updateTargetId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post("/api/v1/sampling")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: raviPondId,
          date: "2026-10-20",
          previous: 16.0,
          present: 19.0,
          weightGain: 3.0,
          adg: 0.428,
          sr: 80.0,
          biomass: 1520.0,
          totalFeed: 1600.0,
          fcr: 1.052,
        });
      updateTargetId = res.body.id;
    });

    it("updates all eight fields while preserving the record ID", async () => {
      const res = await request(app)
        .put(`/api/v1/sampling/${updateTargetId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          previous: 16.5,
          present: 20.0,
          weightGain: 3.5,
          adg: 0.5,
          sr: 85.0,
          biomass: 1700.0,
          totalFeed: 1750.0,
          fcr: 1.029,
        });

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(updateTargetId); // ID preserved
      expect(res.body.previous).toBe(16.5);
      expect(res.body.present).toBe(20.0);
      expect(res.body.weightGain).toBe(3.5);
      expect(res.body.adg).toBe(0.5);
      expect(res.body.sr).toBe(85.0);
      expect(res.body.biomass).toBe(1700.0);
      expect(res.body.totalFeed).toBe(1750.0);
      expect(res.body.fcr).toBe(1.029);

      // Verify AuditLog for UPDATE
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entity: "SamplingRecord",
          entityId: updateTargetId,
          action: "UPDATE",
        },
      });
      expect(auditLog).not.toBeNull();
      expect(auditLog?.before).toBeDefined();
      expect(auditLog?.after).toBeDefined();
    });

    it("returns 404 for non-existent record ID", async () => {
      const res = await request(app)
        .put("/api/v1/sampling/00000000-0000-0000-0000-999999999999")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({ present: 22.0 });

      expect(res.status).toBe(404);
    });
  });

  describe("RBAC & Context Isolation", () => {
    it("strictly prohibits FARM_USER from creating sampling for another farmer's pond (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/sampling")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: otherPondId, // Suresh's pond
          date: "2026-10-25",
          previous: 10,
          present: 12,
          weightGain: 2,
          adg: 0.28,
          sr: 75,
          biomass: 900,
          totalFeed: 1000,
          fcr: 1.11,
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Access denied");
    });

    it("FARM_USER cannot list sampling records belonging to another farmer", async () => {
      const res = await request(app)
        .get("/api/v1/sampling")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      for (const rec of res.body.data) {
        expect(rec.farmerId).toBe(raviFarmerId);
      }
    });

    it("retrieves sampling record by ID with DOC and pond information", async () => {
      const listRes = await request(app)
        .get(`/api/v1/sampling?pondId=${raviPondId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.length).toBeGreaterThan(0);

      const target = listRes.body.data[0];
      const getRes = await request(app)
        .get(`/api/v1/sampling/${target.id}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.id).toBe(target.id);
      expect(getRes.body.doc).toBeGreaterThan(0);
      expect(getRes.body.pond.number).toBeDefined();
    });
  });
});
