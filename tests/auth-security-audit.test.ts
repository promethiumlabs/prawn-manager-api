import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { envSchema } from "../src/config/env.js";
import { hashToken } from "../src/modules/auth/token.utils.js";
import argon2 from "argon2";

describe("7. Targeted Security Audit Verification", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("Environment Configuration & Secret Safety", () => {
    it("rejects production configuration with default development JWT_SECRET", () => {
      const invalidEnv = {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/prawn_farm_dev",
        JWT_SECRET: "super-secret-jwt-key-for-development-32chars-minimum",
        CORS_ORIGIN: "https://prawn.example.com",
      };

      const result = envSchema.safeParse(invalidEnv);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.format().JWT_SECRET?._errors[0]).toContain(
          "Production environment cannot use default or development JWT_SECRET"
        );
      }
    });

    it("rejects production configuration with wildcard CORS_ORIGIN (*)", () => {
      const invalidEnv = {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/prawn_farm_dev",
        JWT_SECRET: "production-strong-entropy-secret-key-999999999999999",
        CORS_ORIGIN: "*",
      };

      const result = envSchema.safeParse(invalidEnv);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.format().CORS_ORIGIN?._errors[0]).toContain(
          "Production environment cannot use wildcard CORS_ORIGIN (*)"
        );
      }
    });

    it("accepts valid production configuration", () => {
      const validEnv = {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/prawn_farm_dev",
        JWT_SECRET: "production-strong-entropy-secret-key-999999999999999",
        CORS_ORIGIN: "https://app.prawnfarm.com",
      };

      const result = envSchema.safeParse(validEnv);
      expect(result.success).toBe(true);
    });
  });

  describe("Rate Limiting Enforcement & Error Safety", () => {
    it("rate limiter activates when limit is exceeded and returns safe 429 response", async () => {
      // Send 52 rapid requests without the bypass header to trigger rate limit (max 50)
      let rateLimitedResponse: request.Response | null = null;

      for (let i = 0; i < 52; i++) {
        const res = await request(app)
          .post("/api/v1/auth/login")
          .send({ username: "master", password: "wrong_password" });

        if (res.status === 429) {
          rateLimitedResponse = res;
          break;
        }
      }

      expect(rateLimitedResponse).not.toBeNull();
      expect(rateLimitedResponse!.status).toBe(429);
      expect(rateLimitedResponse!.body).toEqual({
        error: "Too Many Requests",
        message: "Too many authentication attempts. Please try again later.",
      });
      // Header check
      expect(rateLimitedResponse!.headers).toHaveProperty("ratelimit-limit");
      // Security check: no stack traces or secrets leaked
      expect(rateLimitedResponse!.body).not.toHaveProperty("stack");
    });
  });

  describe("Password & Token Cryptographic Security", () => {
    it("passwords in PostgreSQL are hashed with Argon2 and plaintext passwords never stored", async () => {
      const users = await prisma.user.findMany({ select: { username: true, passwordHash: true } });
      expect(users.length).toBeGreaterThan(0);

      for (const u of users) {
        expect(u.passwordHash).not.toBe("master123");
        expect(u.passwordHash).not.toBe("admin123");
        expect(u.passwordHash).not.toBe("farmer123");
        // Verify Argon2 hash structure ($argon2id$)
        expect(u.passwordHash.startsWith("$argon2")).toBe(true);
      }
    });

    it("refresh tokens are stored strictly as SHA-256 hashes and raw tokens never appear in database", async () => {
      const loginRes = await request(app)
        .post("/api/v1/auth/login")
        .set("x-skip-rate-limit", "true")
        .send({ username: "master", password: "master123" });

      const rawRefreshToken = loginRes.body.refreshToken;
      expect(rawRefreshToken.length).toBe(80); // 40 bytes hex

      // Database search: raw refresh token string must NEVER exist in PostgreSQL
      const plaintextMatch = await prisma.refreshToken.findMany({
        where: { tokenHash: rawRefreshToken },
      });
      expect(plaintextMatch.length).toBe(0);

      // SHA-256 hashed token MUST exist in PostgreSQL
      const expectedHash = hashToken(rawRefreshToken);
      const hashMatch = await prisma.refreshToken.findUnique({
        where: { tokenHash: expectedHash },
      });
      expect(hashMatch).not.toBeNull();
      expect(hashMatch!.tokenHash).toBe(expectedHash);
    });
  });
});
