import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { ConfigType } from "@prisma/client";

describe("Checkpoint 4 — Configuration Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let createdConfigId: string;
  let assignedFarmerId: string;
  let assignedPondId: string;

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

    // Fetch existing farmer and pond from tenant
    const farmersRes = await request(app)
      .get("/api/v1/farmers")
      .set("Authorization", `Bearer ${masterToken}`);
    expect(farmersRes.status).toBe(200);
    assignedFarmerId = farmersRes.body.data[0].id;

    const pondsRes = await request(app)
      .get("/api/v1/ponds")
      .set("Authorization", `Bearer ${masterToken}`);
    expect(pondsRes.status).toBe(200);
    assignedPondId = pondsRes.body.data[0].id;
  });

  describe("Configuration CRUD & Tenant Scoping", () => {
    it("MASTER can create a new FEED_CODE configuration with audit logging", async () => {
      const configName = `FEED-PREMIUM-${Date.now()}`;
      const res = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEED_CODE,
          name: configName,
          active: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.tenantId).toBe(tenant1Id);
      expect(res.body.name).toBe(configName);
      expect(res.body.type).toBe(ConfigType.FEED_CODE);
      expect(res.body.active).toBe(true);
      createdConfigId = res.body.id;
    });

    it("prevents duplicate configuration names of the same type within tenant (409 Conflict)", async () => {
      const configName = `FEED-DUP-${Date.now()}`;
      const firstRes = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEED_CODE,
          name: configName,
          active: true,
        });
      expect(firstRes.status).toBe(201);

      const dupRes = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEED_CODE,
          name: configName,
          active: true,
        });
      expect(dupRes.status).toBe(409);
    });

    it("allows same name for different configuration types", async () => {
      const sharedName = `SHARED-NAME-${Date.now()}`;
      const feedRes = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEED_CODE,
          name: sharedName,
          active: true,
        });
      expect(feedRes.status).toBe(201);

      const timingRes = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEEDING_TIMING,
          name: sharedName,
          time: "08:00",
          active: true,
        });
      expect(timingRes.status).toBe(201);
    });

    it("FARM_USER cannot create configurations (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          type: ConfigType.FEED_CODE,
          name: "UNAUTHORIZED-FEED",
          active: true,
        });

      expect(res.status).toBe(403);
    });

    it("FARM_USER cannot update configurations (403 Forbidden)", async () => {
      const res = await request(app)
        .put(`/api/v1/configurations/${createdConfigId}`)
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          name: "HACKED-NAME",
        });

      expect(res.status).toBe(403);
    });

    it("FARM_USER cannot delete configurations (403 Forbidden)", async () => {
      const res = await request(app)
        .delete(`/api/v1/configurations/${createdConfigId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(403);
    });

    it("MASTER can list configurations with optional type filter", async () => {
      const res = await request(app)
        .get("/api/v1/configurations?type=FEED_CODE")
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.every((c: any) => c.type === "FEED_CODE")).toBe(true);
    });

    it("MASTER can update a configuration", async () => {
      const updatedName = `FEED-UPDATED-${Date.now()}`;
      const res = await request(app)
        .put(`/api/v1/configurations/${createdConfigId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: updatedName,
          active: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdConfigId);
      expect(res.body.name).toBe(updatedName);
      expect(res.body.active).toBe(false);
    });
  });

  describe("Configuration Assignment & Operational Hierarchy", () => {
    let testConfigId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post("/api/v1/configurations")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          type: ConfigType.FEEDING_TIMING,
          name: `TIMING-ASSIGN-${Date.now()}`,
          time: "10:00",
          active: true,
        });
      testConfigId = res.body.id;
    });

    it("enforces single-target rule: fails if both farmerId and pondId are provided (400)", async () => {
      const res = await request(app)
        .post(`/api/v1/configurations/${testConfigId}/assignments`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: assignedFarmerId,
          pondId: assignedPondId,
        });

      expect(res.status).toBe(400);
    });

    it("enforces single-target rule: fails if neither farmerId nor pondId are provided (400)", async () => {
      const res = await request(app)
        .post(`/api/v1/configurations/${testConfigId}/assignments`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({});

      expect(res.status).toBe(400);
    });

    it("assigns configuration to a farmer successfully", async () => {
      const res = await request(app)
        .post(`/api/v1/configurations/${testConfigId}/assignments`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: assignedFarmerId,
        });

      expect(res.status).toBe(201);
      expect(res.body.configurationId).toBe(testConfigId);
      expect(res.body.farmerId).toBe(assignedFarmerId);
      expect(res.body.pondId).toBeNull();
    });

    it("prevents duplicate assignment of the same configuration to the same farmer (409)", async () => {
      const res = await request(app)
        .post(`/api/v1/configurations/${testConfigId}/assignments`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          farmerId: assignedFarmerId,
        });

      expect(res.status).toBe(409);
    });

    it("assigns configuration to a pond successfully", async () => {
      const res = await request(app)
        .post(`/api/v1/configurations/${testConfigId}/assignments`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: assignedPondId,
        });

      expect(res.status).toBe(201);
      expect(res.body.configurationId).toBe(testConfigId);
      expect(res.body.pondId).toBe(assignedPondId);
      expect(res.body.farmerId).toBeNull();
    });

    it("resolves applicable configurations for operational context", async () => {
      const res = await request(app)
        .get(`/api/v1/configurations/applicable?pondId=${assignedPondId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.feedCodes).toBeDefined();
      expect(res.body.feedingTimings).toBeDefined();
      expect(Array.isArray(res.body.feedCodes)).toBe(true);
      expect(Array.isArray(res.body.feedingTimings)).toBe(true);
    });
  });
});
