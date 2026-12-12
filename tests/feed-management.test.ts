import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { ConfigType } from "@prisma/client";

describe("Checkpoint 5 — Feed Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let raviFarmerId: string;
  let raviPondId: string;
  let otherPondId: string;
  let feedCodeId: string;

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

    // Retrieve active Feed Code configuration
    const config = await prisma.configuration.findFirst({
      where: { tenantId: tenant1Id, type: ConfigType.FEED_CODE, active: true },
    });
    feedCodeId = config!.id;
  });

  describe("Feed Record Creation & Upserting", () => {
    let recordId: string;
    const testDate = "2026-10-01";

    it("FARM_USER can create a new Feed record for their assigned pond", async () => {
      const res = await request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: raviPondId,
          date: testDate,
          quantities: {
            "timing-1": 15,
            "timing-2": 20,
            "timing-3": 25,
            "timing-4": 20,
          },
          feedCodeId,
        });

      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
      expect(res.body.pondId).toBe(raviPondId);
      expect(res.body.farmerId).toBe(raviFarmerId);
      expect(res.body.date).toBe(testDate);
      expect(res.body.totalFeed).toBe(80); // 15 + 20 + 25 + 20
      expect(res.body.cumulativeFeed).toBeGreaterThanOrEqual(80);
      expect(res.body.doc).toBeGreaterThan(0);
      expect(res.body.feedCodeId).toBe(feedCodeId);
      expect(res.body.feedCode.name).toBeDefined();

      recordId = res.body.id;

      // Verify AuditLog
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entity: "FeedRecord",
          entityId: recordId,
          action: "CREATE",
        },
      });
      expect(auditLog).not.toBeNull();
      expect(auditLog?.editor).toBe("Ravi Kumar");
    });

    it("repeated submission for the same pond and date updates the existing record and preserves ID", async () => {
      const res = await request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: raviPondId,
          date: testDate,
          quantities: {
            "timing-1": 20,
            "timing-2": 20,
            "timing-3": 25,
            "timing-4": 25,
          },
          feedCodeId,
        });

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(recordId); // Preserved ID!
      expect(res.body.totalFeed).toBe(90); // 20 + 20 + 25 + 25

      // Verify AuditLog was created for UPDATE
      const auditLog = await prisma.auditLog.findFirst({
        where: {
          entity: "FeedRecord",
          entityId: recordId,
          action: "UPDATE",
        },
      });
      expect(auditLog).not.toBeNull();
    });

    it("enforces unique constraint at database level (no duplicate rows)", async () => {
      const count = await prisma.feedRecord.count({
        where: {
          pondId: raviPondId,
          date: new Date(testDate),
        },
      });
      expect(count).toBe(1);
    });

    it("MASTER can also save feed records in tenant", async () => {
      const masterTestDate = "2026-03-02";
      const res = await request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: raviPondId,
          date: masterTestDate,
          quantities: { "morning": 30 },
        });

      expect(res.status).toBe(200);
      expect(res.body.totalFeed).toBe(30);
      expect(res.body.editor).toBe("Jeffrin Rijo");
    });
  });

  describe("RBAC & Context Isolation", () => {
    it("strictly prohibits FARM_USER from recording feed for another farmer's pond (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          pondId: otherPondId, // Suresh's pond
          date: "2026-03-03",
          quantities: { "t1": 10 },
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain("Access denied");
    });

    it("FARM_USER cannot list feed records of another farmer", async () => {
      const res = await request(app)
        .get("/api/v1/feed")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      for (const rec of res.body.data) {
        expect(rec.farmerId).toBe(raviFarmerId);
      }
    });

    it("rejects invalid pondId (404 Not Found)", async () => {
      const res = await request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: "00000000-0000-0000-0000-999999999999",
          date: "2026-03-04",
          quantities: { "t1": 10 },
        });

      expect(res.status).toBe(404);
    });
  });

  describe("Feed Record Queries & Cumulative Calculations", () => {
    it("retrieves feed record by ID with accurate totalFeed, cumulativeFeed, and DOC", async () => {
      const listRes = await request(app)
        .get(`/api/v1/feed?pondId=${raviPondId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.length).toBeGreaterThan(0);

      const firstRecord = listRes.body.data[0];
      const getRes = await request(app)
        .get(`/api/v1/feed/${firstRecord.id}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.id).toBe(firstRecord.id);
      expect(getRes.body.totalFeed).toBeGreaterThan(0);
      expect(getRes.body.cumulativeFeed).toBeGreaterThanOrEqual(getRes.body.totalFeed);
      expect(getRes.body.doc).toBeGreaterThanOrEqual(0);
      expect(getRes.body.pond.stockingDate).toBeDefined();
    });
  });
});
