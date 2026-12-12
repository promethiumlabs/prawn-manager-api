import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { Role } from "@prisma/client";
import { signAccessToken } from "../src/modules/auth/token.utils.js";
import argon2 from "argon2";

describe("5. Authorization - Role & Tenant Isolation Tests", () => {
  let superAdminToken: string;
  let masterToken: string;
  let farmUserToken: string;
  let mutableUserId: string;
  let mutableUserTenantId: string;

  beforeAll(async () => {
    // 1. Login Super Admin
    const superAdminRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "admin", password: "admin123" });
    superAdminToken = superAdminRes.body.accessToken;

    // 2. Login Master
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    masterToken = masterRes.body.accessToken;

    // 3. Login Farm User
    const farmUserRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    farmUserToken = farmUserRes.body.accessToken;

    // 4. Create a mutable user for testing dynamic role changes in PostgreSQL
    const passwordHash = await argon2.hash("testpass123");
    const mutableUser = await prisma.user.create({
      data: {
        tenantId: "11111111-1111-1111-1111-111111111111",
        role: Role.MASTER,
        name: "Mutable Role User",
        username: "mutable_role_" + Date.now(),
        passwordHash,
        active: true,
        isTenantOwner: false,
      },
    });
    mutableUserId = mutableUser.id;
    mutableUserTenantId = mutableUser.tenantId;
  });

  afterAll(async () => {
    if (mutableUserId) {
      await prisma.user.deleteMany({ where: { id: mutableUserId } });
    }
    await prisma.$disconnect();
  });

  it("SUPER_ADMIN can access SUPER_ADMIN endpoint", async () => {
    const res = await request(app)
      .get("/api/v1/test/super-admin")
      .set("Authorization", `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Access granted for SUPER_ADMIN");
  });

  it("MASTER cannot access SUPER_ADMIN endpoint (403 Forbidden)", async () => {
    const res = await request(app)
      .get("/api/v1/test/super-admin")
      .set("Authorization", `Bearer ${masterToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(res.body.message).toBe("Insufficient permissions for this resource");
  });

  it("FARM_USER cannot access SUPER_ADMIN endpoint (403 Forbidden)", async () => {
    const res = await request(app)
      .get("/api/v1/test/super-admin")
      .set("Authorization", `Bearer ${farmUserToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  it("MASTER can access MASTER endpoint", async () => {
    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${masterToken}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Access granted for MASTER");
  });

  it("FARM_USER cannot access MASTER endpoint (403 Forbidden)", async () => {
    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${farmUserToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
  });

  it("FARM_USER can access FARM_USER endpoint", async () => {
    const res = await request(app)
      .get("/api/v1/test/farm-user")
      .set("Authorization", `Bearer ${farmUserToken}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Access granted for FARM_USER");
  });

  it("enforces tenant context derived strictly from authenticated user", async () => {
    const res = await request(app)
      .get("/api/v1/test/tenant-context")
      .set("Authorization", `Bearer ${masterToken}`);

    expect(res.status).toBe(200);
    expect(res.body.tenantId).toBe("11111111-1111-1111-1111-111111111111");
    expect(res.body.userTenantId).toBe("11111111-1111-1111-1111-111111111111");
  });

  it("stale JWT role cannot retain elevated permissions after a database role change", async () => {
    // 1. User authenticates with role MASTER and obtains access token
    const userRecord = await prisma.user.findUnique({ where: { id: mutableUserId } });
    const originalToken = signAccessToken({
      sub: userRecord!.id,
      tenantId: userRecord!.tenantId,
      role: Role.MASTER,
      tokenVersion: userRecord!.tokenVersion,
      isTenantOwner: false,
    });

    // 2. Token works for MASTER endpoint initially
    const resBefore = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${originalToken}`);
    expect(resBefore.status).toBe(200);

    // 3. Demote user's role in PostgreSQL from MASTER to FARM_USER
    await prisma.user.update({
      where: { id: mutableUserId },
      data: { role: Role.FARM_USER },
    });

    try {
      // 4. Reuse original access token (which contains stale claim role: MASTER)
      const resAfter = await request(app)
        .get("/api/v1/test/master")
        .set("Authorization", `Bearer ${originalToken}`);

      // The old MASTER role permissions must NO LONGER be available!
      expect(resAfter.status).toBe(403);
      expect(resAfter.body.message).toBe("Insufficient permissions for this resource");

      // Verify that the user now executes with verified database role (FARM_USER)
      const resFarmUser = await request(app)
        .get("/api/v1/test/farm-user")
        .set("Authorization", `Bearer ${originalToken}`);
      expect(resFarmUser.status).toBe(200);
    } finally {
      // Reset role back to MASTER
      await prisma.user.update({
        where: { id: mutableUserId },
        data: { role: Role.MASTER },
      });
    }
  });

  it("forged role claims in access token are overridden by database-verified identity", async () => {
    // Ordinary farmer creates a forged token claiming to be SUPER_ADMIN
    const farmer = await prisma.user.findFirst({ where: { username: "ravi" } });
    const forgedAdminToken = signAccessToken({
      sub: farmer!.id,
      tenantId: farmer!.tenantId,
      role: Role.SUPER_ADMIN, // Forged elevated claim
      tokenVersion: farmer!.tokenVersion,
      isTenantOwner: false,
    });

    // Request to SUPER_ADMIN endpoint must be rejected with 403 Forbidden
    const res = await request(app)
      .get("/api/v1/test/super-admin")
      .set("Authorization", `Bearer ${forgedAdminToken}`);

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("Insufficient permissions for this resource");
  });
});
