import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { Role } from "@prisma/client";
import { PLATFORM_TENANT_ID } from "../src/modules/auth/auth.types.js";
import argon2 from "argon2";

describe("6. Owner Master Deactivation Security Behavior", () => {
  let superAdminToken: string;
  let testTenantId: string;
  let ownerMasterToken: string;
  let ownerMasterRefreshToken: string;
  let ordinaryMasterToken: string;
  let farmerToken: string;
  let farmerRefreshToken: string;
  let unrelatedFarmerToken: string;

  beforeAll(async () => {
    const passwordHash = await argon2.hash("testpass123");

    // 1. Super Admin login
    const saLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "admin", password: "admin123" });
    superAdminToken = saLogin.body.accessToken;

    // 2. Create isolated test tenant with Owner Master, Ordinary Master, and Farmer
    const newTenant = await prisma.tenant.create({
      data: {
        name: "Deactivation Test Tenant " + Date.now(),
        active: true,
      },
    });
    testTenantId = newTenant.id;

    const ownerUser = await prisma.user.create({
      data: {
        tenantId: testTenantId,
        role: Role.MASTER,
        name: "Test Tenant Owner",
        username: "deactivate_owner_" + Date.now(),
        passwordHash,
        active: true,
        isTenantOwner: true,
      },
    });

    const ordinaryMasterUser = await prisma.user.create({
      data: {
        tenantId: testTenantId,
        role: Role.MASTER,
        name: "Test Ordinary Master",
        username: "ordinary_master_" + Date.now(),
        passwordHash,
        active: true,
        isTenantOwner: false,
      },
    });

    const farmerUser = await prisma.user.create({
      data: {
        tenantId: testTenantId,
        role: Role.FARM_USER,
        name: "Test Tenant Farmer",
        username: "deactivate_farmer_" + Date.now(),
        passwordHash,
        active: true,
      },
    });

    // Login Owner
    const ownerLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: ownerUser.username, password: "testpass123" });
    ownerMasterToken = ownerLogin.body.accessToken;
    ownerMasterRefreshToken = ownerLogin.body.refreshToken;

    // Login Ordinary Master
    const ordLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: ordinaryMasterUser.username, password: "testpass123" });
    ordinaryMasterToken = ordLogin.body.accessToken;

    // Login Farmer
    const farmerLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: farmerUser.username, password: "testpass123" });
    farmerToken = farmerLogin.body.accessToken;
    farmerRefreshToken = farmerLogin.body.refreshToken;

    // Login Unrelated Farmer (from Tenant 1)
    const unrelatedLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    unrelatedFarmerToken = unrelatedLogin.body.accessToken;
  });

  afterAll(async () => {
    if (testTenantId) {
      await prisma.refreshToken.deleteMany({
        where: { user: { tenantId: testTenantId } },
      });
      await prisma.user.deleteMany({
        where: { tenantId: testTenantId },
      });
      await prisma.tenant.delete({
        where: { id: testTenantId },
      });
    }
    await prisma.$disconnect();
  });

  it("rejects unauthorized deactivation attempt by an ordinary farm user", async () => {
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${unrelatedFarmerToken}`)
      .send({ tenantId: testTenantId });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  it("rejects deactivation attempt by an ordinary MASTER (isTenantOwner = false)", async () => {
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${ordinaryMasterToken}`)
      .send({ tenantId: testTenantId });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(res.body.message).toContain("Only verified tenant owner masters can deactivate their tenant");
  });

  it("rejects tenant identifier manipulation (Master attempting to deactivate another tenant)", async () => {
    const foreignTenantId = "11111111-1111-1111-1111-111111111111"; // Tenant 1
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${ownerMasterToken}`)
      .send({ tenantId: foreignTenantId });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(res.body.message).toContain("Tenant owners can only deactivate their own tenant");
  });

  it("rejects attempts to deactivate the Platform Tenant", async () => {
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ tenantId: PLATFORM_TENANT_ID });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Bad Request");
    expect(res.body.message).toContain("The platform tenant cannot be deactivated");
  });

  it("rejects deactivation of a non-existent tenant", async () => {
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ tenantId: crypto.randomUUID() });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Not Found");
    expect(res.body.message).toContain("Target tenant not found");
  });

  it("executes transactional deactivation when authorized by Super Admin", async () => {
    const res = await request(app)
      .post("/api/v1/auth/owner/deactivate")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ tenantId: testTenantId });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toContain("deactivated successfully");

    // 1. Verify Tenant is inactive in DB
    const tenantRecord = await prisma.tenant.findUnique({
      where: { id: testTenantId },
    });
    expect(tenantRecord!.active).toBe(false);

    // 2. Verify Owner Master is inactive and tokenVersion incremented
    const ownerRecord = await prisma.user.findFirst({
      where: { tenantId: testTenantId, isTenantOwner: true },
    });
    expect(ownerRecord!.active).toBe(false);
    expect(ownerRecord!.tokenVersion).toBeGreaterThan(0);

    // 3. Verify Refresh Tokens for all tenant users are marked revoked
    const activeRefreshTokens = await prisma.refreshToken.findMany({
      where: {
        user: { tenantId: testTenantId },
        revoked: false,
      },
    });
    expect(activeRefreshTokens.length).toBe(0);
  });

  it("rejects existing access tokens for the deactivated tenant", async () => {
    // Owner Master's previous access token
    const resOwner = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${ownerMasterToken}`);

    expect([401, 403]).toContain(resOwner.status);

    // Farmer's previous access token
    const resFarmer = await request(app)
      .get("/api/v1/test/farm-user")
      .set("Authorization", `Bearer ${farmerToken}`);

    expect([401, 403]).toContain(resFarmer.status);
  });

  it("rejects refresh attempts with previous refresh tokens for the deactivated tenant", async () => {
    const resOwnerRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: ownerMasterRefreshToken });

    expect(resOwnerRefresh.status).toBe(401);

    const resFarmerRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: farmerRefreshToken });

    expect(resFarmerRefresh.status).toBe(401);
  });
});
