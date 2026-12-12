import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

describe("Checkpoint 4 — Product Management Integration Tests", () => {
  let masterToken: string;
  let farmUserToken: string;
  let tenant1Id = "11111111-1111-1111-1111-111111111111";
  let createdProductId: string;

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
  });

  describe("Product CRUD & Integrity", () => {
    it("MASTER can create a product with initial stock and automatic ledger entry", async () => {
      const productCode = `PROD-${Date.now()}`;
      const res = await request(app)
        .post("/api/v1/products")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          code: productCode,
          name: "CP Premium Feed 100",
          unit: "bag",
          initialStock: 50,
          lowStock: 10,
          active: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.tenantId).toBe(tenant1Id);
      expect(res.body.code).toBe(productCode);
      expect(res.body.stock).toBe("50");
      expect(res.body.lowStock).toBe("10");
      createdProductId = res.body.id;

      // Verify that an initial Receive stock movement was generated
      const movementsRes = await request(app)
        .get(`/api/v1/inventory/movements?productId=${createdProductId}`)
        .set("Authorization", `Bearer ${masterToken}`);

      expect(movementsRes.status).toBe(200);
      expect(movementsRes.body.data.length).toBe(1);
      expect(movementsRes.body.data[0].kind).toBe("Receive");
      expect(movementsRes.body.data[0].quantity).toBe("50");
    });

    it("prevents duplicate product codes within tenant (409 Conflict)", async () => {
      const productCode = `PROD-DUP-${Date.now()}`;
      const firstRes = await request(app)
        .post("/api/v1/products")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          code: productCode,
          name: "Original Feed",
          unit: "kg",
        });
      expect(firstRes.status).toBe(201);

      const dupRes = await request(app)
        .post("/api/v1/products")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          code: productCode,
          name: "Duplicate Feed",
          unit: "kg",
        });
      expect(dupRes.status).toBe(409);
    });

    it("prohibits direct modification of product stock via update endpoint (400 Bad Request)", async () => {
      const res = await request(app)
        .put(`/api/v1/products/${createdProductId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          stock: 9999, // Direct modification attempt
        });

      expect(res.status).toBe(400);
    });

    it("MASTER can update product metadata (name, unit, lowStock)", async () => {
      const res = await request(app)
        .put(`/api/v1/products/${createdProductId}`)
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          name: "Updated Feed Brand 100",
          lowStock: 15,
        });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("Updated Feed Brand 100");
      expect(res.body.lowStock).toBe("15");
      expect(res.body.stock).toBe("50"); // Preserved!
    });

    it("FARM_USER can read products but cannot create/update/delete (403 Forbidden)", async () => {
      const listRes = await request(app)
        .get("/api/v1/products")
        .set("Authorization", `Bearer ${farmUserToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toBeDefined();

      const getRes = await request(app)
        .get(`/api/v1/products/${createdProductId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);
      expect(getRes.status).toBe(200);

      // Mutations must fail
      const createRes = await request(app)
        .post("/api/v1/products")
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({ code: "FARM_ILLEGAL", name: "Illegal", unit: "kg" });
      expect(createRes.status).toBe(403);

      const updateRes = await request(app)
        .put(`/api/v1/products/${createdProductId}`)
        .set("Authorization", `Bearer ${farmUserToken}`)
        .send({ name: "Illegal Update" });
      expect(updateRes.status).toBe(403);

      const deleteRes = await request(app)
        .delete(`/api/v1/products/${createdProductId}`)
        .set("Authorization", `Bearer ${farmUserToken}`);
      expect(deleteRes.status).toBe(403);
    });

    it("MASTER can soft delete product", async () => {
      const prodCode = `PROD-DEL-${Date.now()}`;
      const createRes = await request(app)
        .post("/api/v1/products")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          code: prodCode,
          name: "Delete Me Feed",
          unit: "kg",
        });
      expect(createRes.status).toBe(201);
      const prodId = createRes.body.id;

      const delRes = await request(app)
        .delete(`/api/v1/products/${prodId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(delRes.status).toBe(200);

      // Subsequent get returns 404
      const getRes = await request(app)
        .get(`/api/v1/products/${prodId}`)
        .set("Authorization", `Bearer ${masterToken}`);
      expect(getRes.status).toBe(404);
    });
  });
});
