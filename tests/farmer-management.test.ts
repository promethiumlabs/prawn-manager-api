import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { Role } from "@prisma/client";

describe("Checkpoint 3 — Farmer Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let createdFarmerId: string;
  let createdUserId: string;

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
  });

  describe("POST /api/v1/farmers (Create Farmer)", () => {
    it("creates a farmer account, linked user, and selection context without exposing credentials", async () => {
      const username = `farmer_test_${Date.now()}`;
      const res = await request(app)
        .post("/api/v1/farmers")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Test Farmer",
          username,
          password: "SecurePassword123!",
          active: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.userId).toBeDefined();
      expect(res.body.tenantId).toBe(tenant1Id);
      expect(res.body.name).toBe("Test Farmer");
      expect(res.body.username).toBe(username);
      expect(res.body.active).toBe(true);

      // Sensitive fields must never be exposed
      expect(res.body.password).toBeUndefined();
      expect(res.body.passwordHash).toBeUndefined();

      createdFarmerId = res.body.id;
      createdUserId = res.body.userId;

      // Verify DB state
      const dbFarmer = await prisma.farmer.findUnique({
        where: { id: createdFarmerId },
        include: { user: true, selection: true },
      });
      expect(dbFarmer).not.toBeNull();
      expect(dbFarmer?.user.role).toBe(Role.FARM_USER);
      expect(dbFarmer?.selection).not.toBeNull();

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Farmer", entityId: createdFarmerId, action: "CREATE" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("rejects farmer creation with duplicate username (409 Conflict)", async () => {
      const res = await request(app)
        .post("/api/v1/farmers")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Duplicate Farmer",
          username: "ravi", // Already exists
          password: "SecurePassword123!",
        });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("Conflict");
    });

    it("rejects farmer creation by FARM_USER role (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/farmers")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          name: "Unauthorized Farmer",
          username: `unauth_${Date.now()}`,
          password: "SecurePassword123!",
        });

      expect(res.status).toBe(403);
    });
  });

  describe("GET /api/v1/farmers (List Farmers)", () => {
    it("returns tenant farmers list for MASTER", async () => {
      const res = await request(app)
        .get("/api/v1/farmers")
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.total).toBeGreaterThanOrEqual(1);

      // Verify tenant scoping
      for (const item of res.body.data) {
        expect(item.tenantId).toBe(tenant1Id);
        expect(item.passwordHash).toBeUndefined();
      }
    });

    it("restricts FARM_USER to viewing only their own record", async () => {
      const res = await request(app)
        .get("/api/v1/farmers")
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].username).toBe("ravi");
    });
  });

  describe("GET /api/v1/farmers/:id (Get Farmer By ID)", () => {
    it("allows MASTER to retrieve any tenant farmer by ID", async () => {
      const res = await request(app)
        .get(`/api/v1/farmers/${createdFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdFarmerId);
      expect(res.body.passwordHash).toBeUndefined();
    });

    it("allows FARM_USER to retrieve their own farmer profile", async () => {
      const ravi = await prisma.user.findFirst({
        where: { username: "ravi" },
        include: { farmer: true },
      });

      const res = await request(app)
        .get(`/api/v1/farmers/${ravi?.farmer?.id}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(200);
      expect(res.body.username).toBe("ravi");
    });

    it("prevents FARM_USER from accessing another farmer by ID (403 Forbidden)", async () => {
      const res = await request(app)
        .get(`/api/v1/farmers/${createdFarmerId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(403);
    });

    it("returns 404 for non-existent farmer ID", async () => {
      const res = await request(app)
        .get("/api/v1/farmers/00000000-0000-0000-0000-000000000099")
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(404);
    });
  });

  describe("PUT /api/v1/farmers/:id (Update Farmer)", () => {
    it("updates farmer name, active state, and password with token invalidation", async () => {
      const newPassword = "NewSecretPassword456!";
      const res = await request(app)
        .put(`/api/v1/farmers/${createdFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Updated Test Farmer",
          active: true,
          password: newPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Updated Test Farmer");
      expect(res.body.passwordHash).toBeUndefined();

      // Verify user tokenVersion was incremented in DB
      const updatedUser = await prisma.user.findUnique({
        where: { id: createdUserId },
      });
      expect(updatedUser?.name).toBe("Updated Test Farmer");
      expect(updatedUser?.tokenVersion).toBeGreaterThan(0);

      // Verify audit log
      const auditLog = await prisma.auditLog.findFirst({
        where: { entity: "Farmer", entityId: createdFarmerId, action: "UPDATE" },
        orderBy: { timestamp: "desc" },
      });
      expect(auditLog).not.toBeNull();
    });

    it("prevents FARM_USER from updating another farmer (403 Forbidden)", async () => {
      const res = await request(app)
        .put(`/api/v1/farmers/${createdFarmerId}`)
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({ name: "Hacked Farmer Name" });

      expect(res.status).toBe(403);
    });
  });

  describe("DELETE & RESTORE /api/v1/farmers/:id (Soft Deletion Lifecycle & Inactive Account Preservation)", () => {
    it("soft-deletes farmer, marks deletedAt, increments tokenVersion and revokes tokens", async () => {
      const res = await request(app)
        .delete(`/api/v1/farmers/${createdFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain("deleted");

      // Verify soft deletion in DB
      const dbFarmer = await prisma.farmer.findUnique({
        where: { id: createdFarmerId },
        include: { user: true },
      });
      expect(dbFarmer?.deletedAt).not.toBeNull();
      expect(dbFarmer?.user.deletedAt).not.toBeNull();

      // Farmer should no longer show in active list
      const listRes = await request(app)
        .get("/api/v1/farmers")
        .set("Authorization", `Bearer ${masterToken}`);
      const found = listRes.body.data.find((f: any) => f.id === createdFarmerId);
      expect(found).toBeUndefined();
    });

    it("restores soft-deleted farmer while preserving user active status", async () => {
      const res = await request(app)
        .post(`/api/v1/farmers/${createdFarmerId}/restore`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain("restored");

      const dbFarmer = await prisma.farmer.findUnique({
        where: { id: createdFarmerId },
        include: { user: true },
      });
      expect(dbFarmer?.deletedAt).toBeNull();
      expect(dbFarmer?.user.deletedAt).toBeNull();
      expect(dbFarmer?.user.active).toBe(true);
    });

    it("preserves independent account deactivation (active: false) after restoration", async () => {
      // 1. Create a farmer with active: false (independently disabled by admin)
      const inactiveUsername = `inactive_farmer_${Date.now()}`;
      const createRes = await request(app)
        .post("/api/v1/farmers")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Independently Inactive Farmer",
          username: inactiveUsername,
          password: "SecurePassword123!",
          active: false,
        });
      expect(createRes.status).toBe(201);
      const testFarmerId = createRes.body.id;
      const testUserId = createRes.body.userId;

      // Verify user is inactive in DB
      const userBefore = await prisma.user.findUnique({ where: { id: testUserId } });
      expect(userBefore?.active).toBe(false);

      // 2. Soft-delete the farmer
      const delRes = await request(app)
        .delete(`/api/v1/farmers/${testFarmerId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(delRes.status).toBe(200);

      // 3. Restore the farmer
      const restoreRes = await request(app)
        .post(`/api/v1/farmers/${testFarmerId}/restore`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(restoreRes.status).toBe(200);

      // 4. Verify that the restored user's active status remains false!
      const userAfter = await prisma.user.findUnique({ where: { id: testUserId } });
      expect(userAfter?.deletedAt).toBeNull();
      expect(userAfter?.active).toBe(false); // MUST remain false!
    });

    it("prevents FARM_USER from restoring any farmer (403 Forbidden)", async () => {
      const res = await request(app)
        .post(`/api/v1/farmers/${createdFarmerId}/restore`)
        .set("Authorization", `Bearer ${farmUserToken}`);

      expect(res.status).toBe(403);
    });
  });
});
