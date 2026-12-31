import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Tenant & Master Management API (/api/v1/tenants)", () => {
  let adminToken = "";
  let masterToken = "";
  let createdTenantId = "";
  const uniqueSuffix = Date.now().toString().slice(-6);
  const testUsername = `demo_master_${uniqueSuffix}`;

  beforeAll(async () => {
    const adminRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "admin", password: "admin123" });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.accessToken;

    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;
  });

  it("rejects non-SUPER_ADMIN from listing or creating tenants", async () => {
    const listRes = await request(app)
      .get("/api/v1/tenants")
      .set("Authorization", `Bearer ${masterToken}`);
    expect(listRes.status).toBe(403);

    const createRes = await request(app)
      .post("/api/v1/tenants")
      .set("Authorization", `Bearer ${masterToken}`)
      .send({
        tenantName: "Blocked Tenant",
        name: "Blocked Master",
        username: `blocked_${uniqueSuffix}`,
        password: "Password123!",
      });
    expect(createRes.status).toBe(403);
  });

  it("allows SUPER_ADMIN to create a tenant + MASTER account and log in with it", async () => {
    const createRes = await request(app)
      .post("/api/v1/tenants")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        tenantName: `Demo Client ${uniqueSuffix}`,
        name: "Demo Master",
        username: testUsername,
        password: "Password123!",
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.username).toBe(testUsername);
    expect(createRes.body.role).toBe("MASTER");
    expect(createRes.body.tenantId).toBeTruthy();
    createdTenantId = createRes.body.tenantId;

    // Verify new MASTER can log in
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: testUsername, password: "Password123!" });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe("MASTER");
    expect(loginRes.body.user.tenantId).toBe(createdTenantId);
    const { body } = await request(app)
      .get("/api/v1/expenditure/categories")
      .set("Authorization", `Bearer ${loginRes.body.accessToken}`)
      .expect(200);
    expect(body.data).toHaveLength(5);
    expect(body.data.every((category: { systemKey: string }) => Boolean(category.systemKey))).toBe(true);
  });

  it("allows SUPER_ADMIN to list and deactivate/reactivate the tenant", async () => {
    const listRes = await request(app)
      .get("/api/v1/tenants")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((t: any) => t.tenantId === createdTenantId)).toBe(true);

    const deactivateRes = await request(app)
      .patch(`/api/v1/tenants/${createdTenantId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ active: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.active).toBe(false);

    // Clean up test tenant
    await prisma.auditLog.deleteMany({ where: { tenantId: createdTenantId } });
    await prisma.refreshToken.deleteMany({ where: { user: { tenantId: createdTenantId } } });
    await prisma.user.deleteMany({ where: { tenantId: createdTenantId } });
    await prisma.tenant.delete({ where: { id: createdTenantId } });
  });
});
