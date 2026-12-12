import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";

describe("Checkpoint 5 — Feed & Tray Concurrency & Idempotency Tests", () => {
  let masterToken: string;
  let raviPondId: string;

  beforeAll(async () => {
    const masterRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username: "master", password: "master123" });
    expect(masterRes.status).toBe(200);
    masterToken = masterRes.body.accessToken;

    const raviUser = await prisma.user.findFirst({
      where: { username: "ravi" },
      include: { farmer: { include: { ponds: true } } },
    });
    raviPondId = raviUser!.farmer!.ponds[0]!.id;
  });

  it("handles 5 simultaneous concurrent Feed record submissions for the same pond and date safely without duplicates", async () => {
    const concurrentDate = "2026-03-10";

    // Dispatch 5 concurrent requests with slight quantity variations
    const promises = Array.from({ length: 5 }).map((_, index) =>
      request(app)
        .post("/api/v1/feed")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: raviPondId,
          date: concurrentDate,
          quantities: {
            t1: 10 + index,
            t2: 20,
          },
        })
    );

    const results = await Promise.all(promises);

    // All should succeed with 200 OK
    for (const res of results) {
      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
    }

    // All results must share the exact same record ID
    const returnedIds = new Set(results.map((r) => r.body.id));
    expect(returnedIds.size).toBe(1);

    // Database must contain exactly 1 row
    const count = await prisma.feedRecord.count({
      where: {
        pondId: raviPondId,
        date: new Date(concurrentDate),
      },
    });
    expect(count).toBe(1);
  });

  it("handles 5 simultaneous concurrent Tray record submissions for the same pond and date safely without duplicates", async () => {
    const concurrentDate = "2026-03-11";

    const promises = Array.from({ length: 5 }).map((_, index) =>
      request(app)
        .post("/api/v1/tray")
        .set("Authorization", `Bearer ${masterToken}`)
        .send({
          pondId: raviPondId,
          date: concurrentDate,
          quantities: {
            tray1: 0.1 * (index + 1),
          },
        })
    );

    const results = await Promise.all(promises);

    for (const res of results) {
      expect(res.status).toBe(200);
      expect(res.body.id).toBeDefined();
    }

    const returnedIds = new Set(results.map((r) => r.body.id));
    expect(returnedIds.size).toBe(1);

    const count = await prisma.trayRecord.count({
      where: {
        pondId: raviPondId,
        date: new Date(concurrentDate),
      },
    });
    expect(count).toBe(1);
  });
});
