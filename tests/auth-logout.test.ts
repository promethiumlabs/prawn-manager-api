import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { hashToken } from "../src/modules/auth/token.utils.js";

describe("4. Authentication - Logout & Session Revocation Tests", () => {
  let userRefreshToken: string;

  beforeAll(async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });

    userRefreshToken = loginRes.body.refreshToken;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("logs out successfully and persists token revocation in the database", async () => {
    const res = await request(app)
      .post("/api/v1/auth/logout")
      .send({ refreshToken: userRefreshToken });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Logged out successfully");

    // Database check: verify revoked flag is true
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(userRefreshToken) },
    });
    expect(tokenRecord).toBeDefined();
    expect(tokenRecord!.revoked).toBe(true);
  });

  it("prevents using the logged-out refresh token", async () => {
    const refreshRes = await request(app)
      .post("/api/v1/auth/refresh")
      .set("x-skip-rate-limit", "true")
      .send({ refreshToken: userRefreshToken });

    // Since it's already revoked, attempting to use it triggers reuse detection / revocation rejection
    expect(refreshRes.status).toBe(401);
  });

  it("handles logout gracefully when token is unknown or already expired without leaking errors", async () => {
    const res = await request(app)
      .post("/api/v1/auth/logout")
      .send({ refreshToken: "already_unknown_token_99999" });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe("Logged out successfully");
  });
});
