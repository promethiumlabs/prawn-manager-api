import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import argon2 from "argon2";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { Role } from "@prisma/client";

describe("1. Authentication - Login Tests", () => {
  const testTenantId = "11111111-1111-1111-1111-111111111111";
  let inactiveUserId: string;
  let softDeletedUserId: string;
  let inactiveTenantId: string;
  let inactiveTenantUserId: string;

  beforeAll(async () => {
    const passwordHash = await argon2.hash("testpass123");

    // Create an inactive user
    const inactiveUser = await prisma.user.create({
      data: {
        tenantId: testTenantId,
        role: Role.FARM_USER,
        name: "Inactive User",
        username: "inactive_user_" + Date.now(),
        passwordHash,
        active: false,
      },
    });
    inactiveUserId = inactiveUser.id;

    // Create a soft-deleted user
    const softDeletedUser = await prisma.user.create({
      data: {
        tenantId: testTenantId,
        role: Role.FARM_USER,
        name: "Deleted User",
        username: "deleted_user_" + Date.now(),
        passwordHash,
        active: true,
        deletedAt: new Date(),
      },
    });
    softDeletedUserId = softDeletedUser.id;

    // Create an inactive tenant and user
    const inactiveTenant = await prisma.tenant.create({
      data: {
        name: "Inactive Tenant " + Date.now(),
        active: false,
      },
    });
    inactiveTenantId = inactiveTenant.id;

    const inactiveTenantUser = await prisma.user.create({
      data: {
        tenantId: inactiveTenantId,
        role: Role.MASTER,
        name: "Inactive Tenant Owner",
        username: "inactive_tenant_user_" + Date.now(),
        passwordHash,
        active: true,
      },
    });
    inactiveTenantUserId = inactiveTenantUser.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        id: { in: [inactiveUserId, softDeletedUserId, inactiveTenantUserId] },
      },
    });
    if (inactiveTenantId) {
      await prisma.tenant.delete({ where: { id: inactiveTenantId } });
    }
    await prisma.$disconnect();
  });

  it("succeeds with valid credentials and returns tokens + user details", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("accessToken");
    expect(res.body).toHaveProperty("refreshToken");
    expect(res.body.user).toMatchObject({
      username: "master",
      name: "Jeffrin Rijo",
      role: Role.MASTER,
      isTenantOwner: true,
    });
    expect(typeof res.body.accessToken).toBe("string");
    expect(typeof res.body.refreshToken).toBe("string");
  });

  it("rejects invalid password with 401 and generic error message", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "wrong_password" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toBe("Invalid username or password");
    // Ensure no stack trace or hash leaked
    expect(res.body).not.toHaveProperty("passwordHash");
    expect(res.body).not.toHaveProperty("stack");
  });

  it("rejects unknown username with 401 and identical generic error message", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "non_existent_user_999", password: "anyPassword123" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toBe("Invalid username or password");
  });

  it("rejects inactive user with 403 Forbidden", async () => {
    const user = await prisma.user.findUnique({ where: { id: inactiveUserId } });
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: user!.username, password: "testpass123" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(res.body.message).toBe("User account is inactive");
  });

  it("rejects soft-deleted user with 401 (treated as non-existent)", async () => {
    const user = await prisma.user.findUnique({ where: { id: softDeletedUserId } });
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: user!.username, password: "testpass123" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toBe("Invalid username or password");
  });

  it("rejects users belonging to an inactive tenant with 403 Forbidden", async () => {
    const user = await prisma.user.findUnique({ where: { id: inactiveTenantUserId } });
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: user!.username, password: "testpass123" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(res.body.message).toBe("Tenant account is inactive");
  });

  it("rejects malformed requests (missing password or empty username) with 400 Bad Request", async () => {
    const res1 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "" });

    expect(res1.status).toBe(400);
    expect(res1.body.error).toBe("Bad Request");

    const res2 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master" });

    expect(res2.status).toBe(400);
    expect(res2.body.error).toBe("Bad Request");
  });
});
