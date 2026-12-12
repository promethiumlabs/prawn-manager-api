import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Health API Endpoints", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("GET /health returns 200 with status ok and connected database", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      database: "connected",
      version: "1.0.0",
    });
    expect(typeof res.body.uptime).toBe("number");
    expect(typeof res.body.timestamp).toBe("string");
  });

  it("GET /api/v1/health returns identical health payload", async () => {
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: "ok",
      database: "connected",
      version: "1.0.0",
    });
  });

  it("GET /non-existent-route returns 404", async () => {
    const res = await request(app).get("/non-existent-route");

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty("error", "Not Found");
  });
});
