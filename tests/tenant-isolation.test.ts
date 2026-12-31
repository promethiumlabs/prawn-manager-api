import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

const seededTenant = "11111111-1111-1111-1111-111111111111";
const suffix = randomUUID().slice(0, 8);
const base = "/api/v1";
type Method = "get" | "post" | "patch" | "put" | "delete";
const api = (token: string, method: Method, path: string) =>
  request(app)[method](base + path).set("Authorization", "Bearer " + token);

async function login(username: string, password: string) {
  const { body } = await request(app).post(base + "/auth/login")
    .set("x-skip-rate-limit", "true").send({ username, password }).expect(200);
  return body.accessToken as string;
}

describe("operational tenant isolation", () => {
  let clientId: string;
  let clientFarmerId: string;
  let master: string;
  let otherMaster: string;
  let admin: string;
  let farmer: string;
  let ownFarmerId: string;
  let otherSeededFarmerId: string;
  let farmId: string;
  let pondId: string;
  let productId: string;
  const configurationIds: string[] = [];
  const feedIds: string[] = [];

  beforeAll(async () => {
    if (process.env["NODE_ENV"] !== "test") throw new Error("Use the isolated integration database");
    const tenant = await prisma.tenant.create({ data: { name: "Isolation " + suffix } });
    clientId = tenant.id;
    const password = "isolation-fixture-password";
    const passwordHash = await argon2.hash(password);
    const username = "isolation-" + suffix;
    await prisma.user.create({
      data: { tenantId: clientId, name: "Isolated master", username, role: "MASTER", passwordHash },
    });
    const farmerUser = await prisma.user.create({
      data: { tenantId: clientId, name: "Isolated farmer", username: username + "-farmer", role: "FARM_USER", passwordHash },
    });
    clientFarmerId = (await prisma.farmer.create({ data: { tenantId: clientId, userId: farmerUser.id } })).id;
    master = await login("master", "master123");
    otherMaster = await login(username, password);
    admin = await login("admin", "admin123");
    farmer = await login("ravi", "farmer123");
    ownFarmerId = (await prisma.farmer.findFirstOrThrow({ where: { user: { username: "ravi" }, tenantId: seededTenant } })).id;
    otherSeededFarmerId = (await prisma.farmer.findFirstOrThrow({ where: { user: { username: "suresh" }, tenantId: seededTenant } })).id;
    const pond = await prisma.pond.findFirstOrThrow({ where: { tenantId: seededTenant, farmerId: ownFarmerId, deletedAt: null } });
    pondId = pond.id;
    farmId = pond.farmId;
    productId = (await prisma.product.findFirstOrThrow({ where: { tenantId: seededTenant, deletedAt: null } })).id;
  });

  afterAll(async () => {
    if (!clientId) return;
    await prisma.auditLog.deleteMany({
      where: { OR: [{ tenantId: clientId }, { entity: "FeedRecord", entityId: { in: feedIds } }] },
    });
    await prisma.feedRecord.deleteMany({ where: { id: { in: feedIds } } });
    await prisma.configurationAssignment.deleteMany({ where: { configurationId: { in: configurationIds } } });
    await prisma.configuration.deleteMany({ where: { id: { in: configurationIds } } });
    await prisma.farmerSelection.deleteMany({ where: { farmerId: clientFarmerId } });
    await prisma.farmer.deleteMany({ where: { tenantId: clientId } });
    await prisma.user.deleteMany({ where: { tenantId: clientId } });
    await prisma.tenant.delete({ where: { id: clientId } });
  });

  it("hides foreign hierarchy details and nested counts and rejects foreign structural writes", async () => {
    const details = [
      { collection: "farmers", id: ownFarmerId, changes: { name: "Forbidden" } },
      { collection: "farms", id: farmId, changes: { name: "Forbidden" } },
      { collection: "ponds", id: pondId, changes: { number: "Forbidden" } },
    ];
    for (const { collection, id, changes } of details) {
      const path = "/" + collection + "/" + id;
      await api(master, "get", path).expect(200);
      const foreign = await api(otherMaster, "get", path).expect(404);
      const absent = await api(otherMaster, "get", "/" + collection + "/" + randomUUID()).expect(404);
      expect(foreign.body).toEqual(absent.body);
      await api(admin, "get", path).expect(404);
      await api(otherMaster, "put", path).send(changes).expect(404);
      await api(otherMaster, "patch", path).send(changes).expect(404);
      await api(otherMaster, "delete", path).expect(404);
    }
    await api(otherMaster, "post", "/farms")
      .send({ farmerId: ownFarmerId, name: "Invalid", location: "Invalid", owner: "Invalid" }).expect(400);
    await api(otherMaster, "post", "/ponds").send({
      farmId, number: "Foreign", wsa: 1, stocking: 100, density: 1, stockingDate: "2026-01-01",
      waterSource: "Sea", salinity: "10", soil: "Clay",
    }).expect(404);
    await api(otherMaster, "get", "/farms").query({ farmerId: ownFarmerId }).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ data: [], total: 0 }));
    await api(otherMaster, "get", "/ponds").query({ farmId }).expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ data: [], total: 0 }));
    const created = await api(otherMaster, "post", "/farmers").send({
      name: "Tenant scoped farmer", username: "scoped-" + suffix, password: "fixture-password",
      tenantId: seededTenant, role: "SUPER_ADMIN",
    }).expect(201);
    expect(created.body.tenantId).toBe(clientId);
    await api(master, "get", "/farmers/" + created.body.id).expect(404);
  });

  it("scopes operational lists, stock totals, guessed IDs and writes to the signed-in client", async () => {
    for (const resource of ["feed", "tray", "sampling", "inventory/movements", "products"]) {
      const response = await api(otherMaster, "get", "/" + resource).query({ tenantId: seededTenant }).expect(200);
      expect(response.body).toMatchObject({ data: [], total: 0 });
    }
    for (const resource of ["feed", "tray", "sampling"]) {
      const { body } = await api(master, "get", "/" + resource).expect(200);
      expect(body.data.length).toBeGreaterThan(0);
      await api(otherMaster, "get", "/" + resource + "/" + body.data[0].id).expect(404);
      if (resource === "sampling") {
        await api(otherMaster, "patch", "/sampling/" + body.data[0].id).send({ present: 2 }).expect(404);
      }
    }
    for (const resource of ["feed", "tray"]) {
      await api(otherMaster, "put", "/" + resource).send({ pondId, date: "2027-01-02", quantities: {} }).expect(404);
    }
    await api(otherMaster, "post", "/sampling").send({
      pondId, date: "2027-01-02", previous: 0, present: 0, weightGain: 0,
      adg: 0, sr: 0, biomass: 0, totalFeed: 0, fcr: 0,
    }).expect(404);
    await api(otherMaster, "get", "/inventory/summary").expect(200).expect([]);
    await api(otherMaster, "get", "/inventory/verify/" + productId).expect(404);
    await api(otherMaster, "get", "/products/" + productId).expect(404);
    await api(otherMaster, "post", "/inventory/movements")
      .send({ productId, kind: "Receive", quantity: 2, date: "2027-01-02" }).expect(404);
    await api(otherMaster, "get", "/tenants").expect(403);
  });

  it("validates application relationships and limits configuration assignments to the farmer", async () => {
    const own = await prisma.configuration.create({
      data: { tenantId: seededTenant, type: "APPLICATION", name: "Own " + suffix },
    });
    const foreign = await prisma.configuration.create({
      data: { tenantId: clientId, type: "APPLICATION", name: "Foreign " + suffix },
    });
    configurationIds.push(own.id, foreign.id);
    await api(master, "get", "/configurations/" + foreign.id).expect(404);
    await api(otherMaster, "get", "/configurations/" + own.id + "/assignments").expect(404);
    await api(master, "post", "/configurations/" + own.id + "/assignments").send({ farmerId: clientFarmerId }).expect(404);
    const ownAssignment = await api(master, "post", "/configurations/" + own.id + "/assignments").send({ pondId }).expect(201);
    await api(master, "post", "/configurations/" + own.id + "/assignments").send({ farmerId: otherSeededFarmerId }).expect(201);
    await api(farmer, "get", "/configurations/" + own.id + "/assignments").expect(200)
      .expect(({ body }) => expect(body.map((assignment: { id: string }) => assignment.id)).toEqual([ownAssignment.body.id]));
    const payload = { pondId, date: "2030-12-12", quantities: {} };
    await api(farmer, "put", "/feed").send({ ...payload, applications: [foreign.id] }).expect(400);
    const saved = await api(farmer, "put", "/feed").send({ ...payload, applications: [own.id] });
    expect([200, 201]).toContain(saved.status);
    feedIds.push(saved.body.id);
    expect(saved.body.applications).toEqual([own.id]);
  });

  it("requires an authorized platform context and rejects inactive clients through either selector", async () => {
    await api(admin, "get", "/context/selection").expect(400);
    await api(admin, "get", "/context/selection").query({ farmerId: clientFarmerId }).expect(200);
    await api(otherMaster, "get", "/context/selection").query({ tenantId: seededTenant }).expect(403);
    await prisma.tenant.update({ where: { id: clientId }, data: { active: false } });
    try {
      await api(admin, "get", "/context/selection").query({ farmerId: clientFarmerId }).expect(404);
      await api(admin, "get", "/context/selection").query({ tenantId: clientId }).expect(404);
      await api(admin, "put", "/context/selection").send({ farmerId: clientFarmerId, farmId: null }).expect(404);
      await api(otherMaster, "get", "/products").expect(403);
    } finally {
      await prisma.tenant.update({ where: { id: clientId }, data: { active: true } });
    }
  });
});
