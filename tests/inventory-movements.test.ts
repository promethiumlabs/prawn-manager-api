import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { MovementKind } from "@prisma/client";

describe("Checkpoint 4 — Inventory Movement & Ledger Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let targetProductId: string;
  let targetFarmerId: string;

  beforeAll(async () => {
    // Login as MASTER
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;

    // Login as FARM_USER (ravi)
    const farmUserRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "ravi", password: "farmer123" });
    expect(farmUserRes.status).toBe(200);
    farmUserToken = farmUserRes.body.accessToken;

    // Get a farmer id
    const farmersRes = await request(app)
      .get("/api/v1/farmers")
      .set("Authorization", `Bearer ${masterToken}`);
    targetFarmerId = farmersRes.body.data[0].id;

    // Create a product for inventory tests
    const prodRes = await request(app)
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${masterToken}`)
      .send({
        code: `INV-${Date.now()}`,
        name: "Inventory Ledger Test Product",
        unit: "kg",
        initialStock: 100,
        lowStock: 20,
      });
    expect(prodRes.status).toBe(201);
    targetProductId = prodRes.body.id;
  });

  describe("Stock Movement Recording & Balance Auditing", () => {
    it("MASTER can record Receive movement increasing product stock", async () => {
      const res = await request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId: targetProductId,
          kind: MovementKind.Receive,
          quantity: 50,
          date: new Date().toISOString(),
        });

      expect(res.status).toBe(201);
      expect(res.body.kind).toBe("Receive");
      expect(res.body.quantity).toBe("50");

      // Verify product balance increased: 100 + 50 = 150
      const prodRes = await request(app)
        .get(`/api/v1/products/${targetProductId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(prodRes.body.stock).toBe("150");
    });

    it("MASTER can record Supply movement reducing product stock", async () => {
      const res = await request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId: targetProductId,
          farmerId: targetFarmerId,
          kind: MovementKind.Supply,
          quantity: 30,
          date: new Date().toISOString(),
        });

      expect(res.status).toBe(201);
      expect(res.body.kind).toBe("Supply");
      expect(res.body.quantity).toBe("30");
      expect(res.body.farmerId).toBe(targetFarmerId);

      // Verify product balance decreased: 150 - 30 = 120
      const prodRes = await request(app)
        .get(`/api/v1/products/${targetProductId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(prodRes.body.stock).toBe("120");
    });

    it("rejects Supply movement when requested quantity exceeds available stock (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId: targetProductId,
          farmerId: targetFarmerId,
          kind: MovementKind.Supply,
          quantity: 9999, // Far exceeds 120
          date: new Date().toISOString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("Insufficient stock");

      // Verify stock was unaffected
      const prodRes = await request(app)
        .get(`/api/v1/products/${targetProductId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(prodRes.body.stock).toBe("120");
    });

    it("verifies ledger balance matches Product.stock exactly", async () => {
      const verifyRes = await request(app)
        .get(`/api/v1/inventory/verify/${targetProductId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.matches).toBe(true);
      expect(verifyRes.body.productStock).toBe("120");
      expect(verifyRes.body.ledgerBalance).toBe("120");
      // Total received: 100 (initial) + 50 = 150
      expect(verifyRes.body.totalReceived).toBe("150");
      // Total supplied: 30
      expect(verifyRes.body.totalSupplied).toBe("30");
    });

    it("FARM_USER cannot record stock movements (403 Forbidden)", async () => {
      const res = await request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({
          productId: targetProductId,
          kind: MovementKind.Receive,
          quantity: 10,
        });

      expect(res.status).toBe(403);
    });

    it("provides aggregated inventory summary with low-stock flags", async () => {
      const summaryRes = await request(app)
        .get("/api/v1/inventory/summary")
        .set("Authorization", `Bearer ${masterToken}`);

      expect(summaryRes.status).toBe(200);
      expect(Array.isArray(summaryRes.body)).toBe(true);
      const found = summaryRes.body.find((item: any) => item.productId === targetProductId);
      expect(found).toBeDefined();
      expect(found.currentStock).toBe("120");
      expect(found.isLowStock).toBe(false);
    });
  });
});
