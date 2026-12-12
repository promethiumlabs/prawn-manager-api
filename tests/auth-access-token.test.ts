import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { env } from "../src/config/env.js";
import { signAccessToken } from "../src/modules/auth/token.utils.js";
import { Role } from "@prisma/client";

describe("2. Authentication - Access Token Tests", () => {
  let validToken: string;
  let testUserId: string;
  let testTenantId: string;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });

    validToken = loginRes.body.accessToken;
    testUserId = loginRes.body.user.id;
    testTenantId = loginRes.body.user.tenantId;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("allows access with valid access token", async () => {
    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${validToken}`);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: testUserId,
      tenantId: testTenantId,
      role: Role.MASTER,
    });
  });

  it("rejects request when token is missing", async () => {
    const res = await request(app).get("/api/v1/test/master");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toContain("Bearer token is required");
  });

  it("rejects request with malformed Authorization header", async () => {
    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", "InvalidHeaderFormat");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });

  it("rejects request with invalid signature", async () => {
    const forgedToken = jwt.sign(
      { sub: testUserId, tenantId: testTenantId, role: Role.MASTER, tokenVersion: 0, isTenantOwner: true },
      "completely_wrong_secret_key_0000000000000000000"
    );

    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${forgedToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toBe("Invalid access token");
  });

  it("rejects expired access token", async () => {
    const expiredToken = jwt.sign(
      { sub: testUserId, tenantId: testTenantId, role: Role.MASTER, tokenVersion: 0, isTenantOwner: true },
      env.JWT_SECRET,
      { expiresIn: "-1s" }
    );

    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
    expect(res.body.message).toBe("Access token has expired");
  });

  it("rejects access token when User.tokenVersion has been incremented", async () => {
    const farmerUser = await prisma.user.findFirst({ where: { username: "ravi" } });
    expect(farmerUser).toBeDefined();

    const currentToken = signAccessToken({
      sub: farmerUser!.id,
      tenantId: farmerUser!.tenantId,
      role: farmerUser!.role,
      tokenVersion: farmerUser!.tokenVersion,
      isTenantOwner: farmerUser!.isTenantOwner,
    });

    const resInitial = await request(app)
      .get("/api/v1/test/farm-user")
      .set("Authorization", `Bearer ${currentToken}`);
    expect(resInitial.status).toBe(200);

    // Increment tokenVersion in database
    await prisma.user.update({
      where: { id: farmerUser!.id },
      data: { tokenVersion: { increment: 1 } },
    });

    try {
      const resAfter = await request(app)
        .get("/api/v1/test/farm-user")
        .set("Authorization", `Bearer ${currentToken}`);

      expect(resAfter.status).toBe(401);
      expect(resAfter.body.message).toBe("Session has been invalidated; please log in again");
    } finally {
      await prisma.user.update({
        where: { id: farmerUser!.id },
        data: { tokenVersion: farmerUser!.tokenVersion },
      });
    }
  });

  it("rejects token when user account has been deactivated in database", async () => {
    const farmerUser = await prisma.user.findFirst({ where: { username: "suresh" } });
    const currentToken = signAccessToken({
      sub: farmerUser!.id,
      tenantId: farmerUser!.tenantId,
      role: farmerUser!.role,
      tokenVersion: farmerUser!.tokenVersion,
      isTenantOwner: farmerUser!.isTenantOwner,
    });

    // Deactivate user
    await prisma.user.update({
      where: { id: farmerUser!.id },
      data: { active: false },
    });

    try {
      const res = await request(app)
        .get("/api/v1/test/farm-user")
        .set("Authorization", `Bearer ${currentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toBe("User account is inactive");
    } finally {
      await prisma.user.update({
        where: { id: farmerUser!.id },
        data: { active: true },
      });
    }
  });

  it("rejects token with tenant/user mismatch (composite security check)", async () => {
    const forgedTenantToken = signAccessToken({
      sub: testUserId,
      tenantId: "00000000-0000-0000-0000-000000000000",
      role: Role.MASTER,
      tokenVersion: 0,
      isTenantOwner: true,
    });

    const res = await request(app)
      .get("/api/v1/test/master")
      .set("Authorization", `Bearer ${forgedTenantToken}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("User account not found or access revoked");
  });
});
