import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env["DATABASE_URL"] ||= "postgresql://postgres:postgres@localhost:5433/prawn_farm_test";
  process.env["JWT_SECRET"] ||= "ephemeral-vitest-signing-secret-32chars-minimum";
});

import { envSchema } from "../src/config/env.js";

describe("Environment & Production Security Validation", () => {
  const validProdEnv = {
    PORT: "4000",
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://app_user:strongpw@db.internal:5432/prawn_prod?sslmode=require",
    CORS_ORIGIN: "https://admin.example.com",
    JWT_SECRET: "a8f92c4e1b7d30659f2a4c8e1d7b3a9f5c6e2d4b8a1f3c5e7d9b0a2c4e6f8a1b",
  };

  it("accepts a valid production environment configuration", () => {
    const parsed = envSchema.safeParse(validProdEnv);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.PORT).toBe(4000);
      expect(parsed.data.CORS_ORIGIN).toBe("https://admin.example.com");
    }
  });

  it("rejects wildcard CORS_ORIGIN (*) in production", () => {
    const parsed = envSchema.safeParse({
      ...validProdEnv,
      CORS_ORIGIN: "*",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects weak or default JWT_SECRET in production", () => {
    const tooShort = envSchema.safeParse({ ...validProdEnv, JWT_SECRET: "short" });
    const containsDev = envSchema.safeParse({
      ...validProdEnv,
      JWT_SECRET: "this-has-development-in-the-string-32chars",
    });
    const containsDefault = envSchema.safeParse({
      ...validProdEnv,
      JWT_SECRET: "secret-jwt-key-copied-from-example-32chars",
    });

    expect(tooShort.success).toBe(false);
    expect(containsDev.success).toBe(false);
    expect(containsDefault.success).toBe(false);
  });

  it("requires DATABASE_URL", () => {
    const parsed = envSchema.safeParse({
      ...validProdEnv,
      DATABASE_URL: "",
    });
    expect(parsed.success).toBe(false);
  });
});
