import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { MovementKind } from "@prisma/client";

describe("Checkpoint 4 — Inventory Concurrency & Row-Level Locking Tests", () => {
  let masterToken: string;
  let targetFarmerId: string;

  beforeAll(async () => {
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;

    const farmersRes = await request(app)
      .get("/api/v1/farmers")
      .set("Authorization", `Bearer ${masterToken}`);
    targetFarmerId = farmersRes.body.data[0].id;
  });

  it("handles 10 concurrent Receive operations safely without lost updates", async () => {
    // 1. Create product with 0 stock
    const prodRes = await request(app)
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${masterToken}`)
      .send({
        code: `CONC-ADD-${Date.now()}`,
        name: "Concurrent Addition Product",
        unit: "kg",
        initialStock: 0,
      });
    expect(prodRes.status).toBe(201);
    const productId = prodRes.body.id;

    // 2. Dispatch 10 parallel Receive requests of 10 units each
    const promises = Array.from({ length: 10 }).map(() =>
      request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId,
          kind: MovementKind.Receive,
          quantity: 10,
        })
    );

    const results = await Promise.all(promises);
    for (const r of results) {
      expect(r.status).toBe(201);
    }

    // 3. Verify total stock is exactly 100
    const finalProdRes = await request(app)
      .get(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${masterToken}`);
    expect(finalProdRes.body.stock).toBe("100");

    // 4. Verify ledger audit
    const verifyRes = await request(app)
      .get(`/api/v1/inventory/verify/${productId}`)
      .set("Authorization", `Bearer ${masterToken}`);
    expect(verifyRes.body.matches).toBe(true);
    expect(verifyRes.body.productStock).toBe("100");
    expect(verifyRes.body.ledgerBalance).toBe("100");
  });

  it("handles concurrent Supply operations competing for limited stock; prevents negative balance", async () => {
    // 1. Create product with exactly 50 units
    const prodRes = await request(app)
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${masterToken}`)
      .send({
        code: `CONC-SUB-${Date.now()}`,
        name: "Concurrent Subtraction Product",
        unit: "kg",
        initialStock: 50,
      });
    expect(prodRes.status).toBe(201);
    const productId = prodRes.body.id;

    // 2. Fire two concurrent Supply operations requesting 30 units each (total 60 > 50)
    // Row-level locking forces them into serial execution:
    // One transaction locks the row, succeeds, leaving 20 units.
    // The second transaction gets the row, sees 20 < 30, and throws 400 Insufficient Stock.
    const [resA, resB] = await Promise.all([
      request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId,
          farmerId: targetFarmerId,
          kind: MovementKind.Supply,
          quantity: 30,
        }),
      request(app)
        .post("/api/v1/inventory/movements")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          productId,
          farmerId: targetFarmerId,
          kind: MovementKind.Supply,
          quantity: 30,
        }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 400]);

    // Verify stock is exactly 20, never negative
    const finalProdRes = await request(app)
      .get(`/api/v1/products/${productId}`)
      .set("Authorization", `Bearer ${masterToken}`);
    expect(finalProdRes.body.stock).toBe("20");

    // Verify ledger balance matches perfectly
    const verifyRes = await request(app)
      .get(`/api/v1/inventory/verify/${productId}`)
      .set("Authorization", `Bearer ${masterToken}`);
    expect(verifyRes.body.matches).toBe(true);
    expect(verifyRes.body.productStock).toBe("20");
    expect(verifyRes.body.ledgerBalance).toBe("20");
  });
});
