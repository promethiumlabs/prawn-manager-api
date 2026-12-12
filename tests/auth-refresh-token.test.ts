import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { hashToken } from "../src/modules/auth/token.utils.js";

describe("3. Authentication - Refresh Token Tests", () => {
  let loginRefreshToken: string;
  let testUserId: string;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });

    loginRefreshToken = loginRes.body.refreshToken;
    testUserId = loginRes.body.user.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("successfully refreshes and rotates token", async () => {
    const res = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: loginRefreshToken });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("accessToken");
    expect(res.body).toHaveProperty("refreshToken");
    expect(res.body.refreshToken).not.toBe(loginRefreshToken);

    // Verify in database that previous token is now marked revoked
    const prevHash = hashToken(loginRefreshToken);
    const prevTokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: prevHash },
    });
    expect(prevTokenRecord).toBeDefined();
    expect(prevTokenRecord!.revoked).toBe(true);

    // Update loginRefreshToken with new rotated token for subsequent tests
    loginRefreshToken = res.body.refreshToken;
  });

  it("rejects previously rotated token and triggers reuse detection (family revocation)", async () => {
    // 1. Refresh once to obtain a new token
    const refresh1 = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: loginRefreshToken });

    expect(refresh1.status).toBe(200);
    const tokenA = loginRefreshToken; // Now consumed/revoked
    const tokenB = refresh1.body.refreshToken; // New active token

    // 2. Attacker attempts to replay tokenA
    const reuseAttempt = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: tokenA });

    expect(reuseAttempt.status).toBe(401);
    expect(reuseAttempt.body.message).toContain("Refresh token reuse detected");

    // 3. Family Revocation: tokenB must also now be revoked in PostgreSQL!
    const tokenBHash = hashToken(tokenB);
    const tokenBRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: tokenBHash },
    });
    expect(tokenBRecord!.revoked).toBe(true);

    // 4. Legitimate user using tokenB should now be rejected as well
    const legitimateAttempt = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: tokenB });

    expect(legitimateAttempt.status).toBe(401);
  });

  it("rejects expired refresh token and marks it revoked", async () => {
    const fakeToken = "expired_raw_refresh_token_test_string_1234567890";
    const fakeHash = hashToken(fakeToken);

    await prisma.refreshToken.create({
      data: {
        userId: testUserId,
        tokenHash: fakeHash,
        familyId: crypto.randomUUID(),
        revoked: false,
        expiresAt: new Date(Date.now() - 10000), // Expired 10s ago
      },
    });

    try {
      const res = await request(app)
        .post("/api/v1/auth/refresh")
        .set("x-skip-rate-limit", "true")
        .send({ refreshToken: fakeToken });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe("Refresh token expired");

      // Verify token was marked revoked in PostgreSQL
      const updatedRecord = await prisma.refreshToken.findUnique({
        where: { tokenHash: fakeHash },
      });
      expect(updatedRecord!.revoked).toBe(true);
    } finally {
      await prisma.refreshToken.deleteMany({ where: { tokenHash: fakeHash } });
    }
  });

  it("rejects completely invalid / nonexistent refresh token", async () => {
    const res = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: "completely_nonexistent_token_string" });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid refresh token");
  });

  it("handles concurrent refresh requests safely and verifies resulting database state", async () => {
    // 1. Obtain a fresh refresh token
    const freshLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    const freshToken = freshLogin.body.refreshToken;

    const initialTokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(freshToken) },
    });
    const familyId = initialTokenRecord!.familyId;

    // 2. Dispatch 3 concurrent requests simultaneously using the same token
    const responses = await Promise.all([
      request(app).post("/api/v1/auth/refresh").set("x-skip-rate-limit", "true").send({ refreshToken: freshToken }),
      request(app).post("/api/v1/auth/refresh").set("x-skip-rate-limit", "true").send({ refreshToken: freshToken }),
      request(app).post("/api/v1/auth/refresh").set("x-skip-rate-limit", "true").send({ refreshToken: freshToken }),
    ]);

    // Conditional update ensures at most 1 rotation can succeed
    const successResponses = responses.filter((r) => r.status === 200);
    const failureResponses = responses.filter((r) => r.status === 401);

    expect(successResponses.length).toBeLessThanOrEqual(1);
    expect(failureResponses.length).toBeGreaterThanOrEqual(2);

    // 3. Database State Verification:
    // When the competing concurrent requests detect that the token was already consumed,
    // reuse detection revokes the entire family in PostgreSQL!
    const familyTokens = await prisma.refreshToken.findMany({
      where: { familyId },
    });

    // Every token in the family must be revoked in the database
    const unrevokedCount = familyTokens.filter((t) => !t.revoked).length;
    expect(unrevokedCount).toBe(0);
  });
});
