import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { expensePeriods, isoDate } from "../src/modules/expenditure/expenditure.dates.js";

const base = "/api/v1/expenditure";
const suffix = randomUUID().slice(0, 8);
const today = "2026-03-01";
const input = (categoryId: string, fields: Record<string, unknown> = {}) => ({
  categoryId,
  expenseDate: today,
  title: "Feed Purchase",
  amount: "1250.10",
  paymentMethod: "UPI",
  paidTo: "Sri Balaji Traders",
  referenceNumber: "REF-001",
  ...fields,
});

describe("expenditure business module", () => {
  const tenantIds: string[] = [];
  let master: string;
  let other: string;
  let farmer: string;
  let otherFarmer: string;
  let superAdmin: string;
  let tenantId: string;
  let otherTenantId: string;
  let feed: string;
  let fuel: string;
  let foreignCategory: string;
  let mainExpense: string;
  let extraExpense: string;

  const api = (method: "get" | "post" | "patch" | "delete", path: string, token: string = master) =>
    request(app)
      [method](base + path)
      .set("Authorization", "Bearer " + token);

  async function login(
    tenant: string,
    role: "MASTER" | "FARM_USER" | "SUPER_ADMIN",
    passwordHash: string,
    label: string
  ) {
    const username = "expense_" + suffix + "_" + label;
    const user = await prisma.user.create({ data: { tenantId: tenant, role, name: label, username, passwordHash } });
    if (role === "FARM_USER") await prisma.farmer.create({ data: { tenantId: tenant, userId: user.id } });
    const result = await request(app)
      .post("/api/v1/auth/login")
      .set("x-skip-rate-limit", "true")
      .send({ username, password: "expense-test-password" })
      .expect(200);
    return result.body.accessToken as string;
  }

  beforeAll(async () => {
    if (process.env["NODE_ENV"] !== "test") throw new Error("Use the isolated test database workflow");
    const a = await prisma.tenant.create({ data: { name: "Expense test " + suffix } });
    const b = await prisma.tenant.create({ data: { name: "Other expense test " + suffix } });
    tenantIds.push(a.id, b.id);
    tenantId = a.id;
    otherTenantId = b.id;
    const hash = await argon2.hash("expense-test-password");
    master = await login(tenantId, "MASTER", hash, "master");
    other = await login(otherTenantId, "MASTER", hash, "other");
    farmer = await login(tenantId, "FARM_USER", hash, "farmer");
    otherFarmer = await login(otherTenantId, "FARM_USER", hash, "other_farmer");
    superAdmin = await login(otherTenantId, "SUPER_ADMIN", hash, "platform");
  });

  afterAll(async () => {
    if (!tenantIds.length) return;
    const tenants = { tenantId: { in: tenantIds } };
    await prisma.auditLog.deleteMany({ where: tenants });
    await prisma.expense.deleteMany({ where: tenants });
    await prisma.expenseCategory.deleteMany({ where: { ...tenants, systemKey: null } });
    await prisma.farmer.deleteMany({ where: tenants });
    await prisma.user.deleteMany({ where: tenants });
    await prisma.tenant.deleteMany({ where: { id: tenants.tenantId } });
  });

  it("requires authentication and blocks farmer accounts across entry points", async () => {
    await request(app)
      .get(base + "/expenses")
      .expect(401);
    for (const path of [
      "/expenses",
      "/summary",
      "/analytics",
      "/categories",
      "/suggestions?kind=title",
      "/export",
    ]) {
      for (const token of [farmer, otherFarmer, superAdmin]) await api("get", path, token).expect(403);
    }
    await api("post", "/expenses", farmer).send({}).expect(403);
  });

  it("automatically provisions exactly five protected defaults for each tenant", async () => {
    const expected = [
      "Capital Expenses", "Direct Expenses", "Financial Expenses", "Indirect Expenses", "Other Expenses",
    ];
    for (const [token, tenant] of [[master, tenantId], [other, otherTenantId]] as const) {
      const { body } = await api("get", "/categories", token).expect(200);
      expect(body.data.map((category: { name: string }) => category.name)).toEqual(expected);
      const direct = body.data.find((category: { systemKey: string }) => category.systemKey === "DIRECT_EXPENSES");
      expect(direct).toMatchObject({ name: "Direct Expenses", isActive: true });
      await api("patch", "/categories/" + direct.id, token).send({ name: "Rename" }).expect(403);
      await api("patch", "/categories/" + direct.id, token).send({ isActive: false }).expect(403);
      await api("patch", "/categories/" + direct.id, token).send({ systemKey: null }).expect(400);
      await api("delete", "/categories/" + direct.id, token).expect(404);
      await api("post", "/categories", token).send({ name: "  DIRECT   expenses " }).expect(409);
      await api("post", "/categories", token).send({ name: "Ordinary", systemKey: "DIRECT_EXPENSES" }).expect(400);
      await prisma.$executeRaw`SELECT provision_expense_category_defaults(${tenant}::uuid)`;
      await prisma.$executeRaw`SELECT provision_expense_category_defaults(${tenant}::uuid)`;
      expect(await prisma.expenseCategory.count({ where: { tenantId: tenant } })).toBe(5);
      const suggestion = await api("get", "/suggestions", token).query({ kind: "category", q: "Dire" }).expect(200);
      expect(suggestion.body.data).toMatchObject([
        { id: direct.id, label: "Direct Expenses", systemKey: "DIRECT_EXPENSES" },
        { label: "Indirect Expenses", systemKey: "INDIRECT_EXPENSES" },
      ]);
      await expect(prisma.$executeRaw`DELETE FROM expense_categories WHERE id = ${direct.id}::uuid`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE expense_categories SET system_key = NULL WHERE id = ${direct.id}::uuid`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE expense_categories SET is_active = false WHERE id = ${direct.id}::uuid`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE expense_categories SET name = 'Altered' WHERE id = ${direct.id}::uuid`).rejects.toThrow();
      await expect(prisma.$executeRaw`
        UPDATE expense_categories SET tenant_id = ${tenant === tenantId ? otherTenantId : tenantId}::uuid
        WHERE id = ${direct.id}::uuid
      `).rejects.toThrow();
    }
  });

  it("normalizes custom categories and excludes obsolete starters and foreign custom categories", async () => {
    const starters = await api("get", "/suggestions").query({ kind: "category", q: "fee" }).expect(200);
    expect(starters.body.data).toEqual([]);
    const first = await api("post", "/categories").send({ name: "  Feed " }).expect(201);
    feed = first.body.id;
    expect(first.body).toMatchObject({ name: "Feed", expenseCount: 0, isActive: true });
    await api("post", "/categories").send({ name: " fEEd  " }).expect(409);
    const fuelResult = await api("post", "/categories").send({ name: " Diesel   Fuel " }).expect(201);
    fuel = fuelResult.body.id;
    await api("patch", "/categories/" + fuel).send({ name: "Indirect Expenses" }).expect(409);
    expect((await api("get", "/categories", other).query({ q: "el f" }).expect(200)).body.data).toEqual([]);
    expect((await api("get", "/suggestions", other).query({ kind: "category", q: "el f" }).expect(200)).body.data).toEqual([]);
    await api("post", "/categories").send({ name: "DIESEL\tFUEL" }).expect(409);
    const foreign = await api("post", "/categories", other).send({ name: "Feed" }).expect(201);
    foreignCategory = foreign.body.id;
    const search = await api("get", "/categories").query({ q: "el f" }).expect(200);
    expect(search.body.data).toMatchObject([{ id: fuel, name: "Diesel Fuel" }]);
  });

  it("rejects invalid amounts, dates, foreign categories and client-supplied tenancy", async () => {
    for (const amount of ["0.00", "-1", "1.001", "1000000000000", "NaN", 1.2]) {
      await api("post", "/expenses").send(input(feed, { amount })).expect(400);
    }
    await api("post", "/expenses")
      .send(input(feed, { expenseDate: "2026-02-30" }))
      .expect(400);
    await api("post", "/expenses").send(input(foreignCategory)).expect(400);
    await api("post", "/expenses")
      .send(input(feed, { tenantId: otherTenantId }))
      .expect(400);
    await api("get", "/expenses").query({ range: "custom", from: today }).expect(400);
    await expect(
      prisma.expense.create({
        data: {
          tenantId,
          categoryId: foreignCategory,
          title: "DB guard",
          amount: "1.00",
          expenseDate: new Date(today),
          createdBy: randomUUID(),
          updatedBy: randomUUID(),
        },
      })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("creates and retrieves exact decimal records without changing operational data", async () => {
    const counts = () =>
      Promise.all([
        prisma.feedRecord.count({ where: { tenantId } }),
        prisma.stockMovement.count({ where: { tenantId } }),
        prisma.product.count({ where: { tenantId } }),
      ]);
    const before = await counts();
    const first = await api("post", "/expenses").send(input(feed, { title: "Client A Feed Purchase" })).expect(201);
    mainExpense = first.body.id;
    expect(first.body).toMatchObject({ amount: "1250.10", expenseDate: today, category: { id: feed } });
    await expect(prisma.$executeRaw`
      UPDATE expenses SET amount = 'NaN'::numeric WHERE id = ${mainExpense}::uuid
    `).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
    const second = await api("post", "/expenses")
      .send(
        input(feed, {
          title: "Feed Transport",
          amount: "0.20",
          referenceNumber: "REF-002",
        })
      )
      .expect(201);
    extraExpense = second.body.id;
    await api("post", "/expenses")
      .send(
        input(fuel, {
          title: "=2+2",
          amount: "30.05",
          expenseDate: "2026-02-28",
          paymentMethod: null,
          paidTo: "Vendor",
          notes: ' "quoted",\nnext line',
        })
      )
      .expect(201);
    await api("get", "/expenses/" + mainExpense)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ id: mainExpense, amount: "1250.10", paidTo: "Sri Balaji Traders" });
      });
    expect(await counts()).toEqual(before);
  });

  it("ranks partial matches and keeps category, title and payee suggestions tenant-scoped", async () => {
    const find = async (kind: string, q: string, token = master) =>
      (await api("get", "/suggestions", token).query({ kind, q }).expect(200)).body.data;
    await api("post", "/categories").send({ name: "Bulk Feed" }).expect(201);
    expect(await find("category", "fee")).toMatchObject([
      { id: feed, label: "Feed" },
      { label: "Bulk Feed" },
    ]);
    expect((await find("category", "")).slice(5, 7)).toMatchObject([
      { id: fuel, label: "Diesel Fuel" },
      { id: feed, label: "Feed" },
    ]);
    expect(await find("title", "fEeD")).toMatchObject([
      { label: "Feed Transport", category: { id: feed } },
      { label: "Client A Feed Purchase", category: { id: feed } },
    ]);
    expect(await find("paidTo", "balaji")).toEqual([{ label: "Sri Balaji Traders" }]);
    expect(await find("title", "feed", other)).toEqual([]);
    expect(await find("paidTo", "Sri", other)).toEqual([]);
    expect((await find("category", "fee", other))[0]).toMatchObject({ id: foreignCategory, label: "Feed" });
  });

  it("filters, counts and paginates, sorting amounts as decimals", async () => {
    const filters = {
      range: "custom",
      from: today,
      to: today,
      categoryId: feed,
      paymentMethod: "UPI",
      sort: "amount",
    };
    const first = await api("get", "/expenses")
      .query({ ...filters, pageSize: 1, direction: "asc" })
      .expect(200);
    const second = await api("get", "/expenses")
      .query({ ...filters, page: 2, pageSize: 1, direction: "asc" })
      .expect(200);
    expect(first.body).toMatchObject({ count: 2, total: "1250.30", data: [{ id: extraExpense }] });
    expect(second.body).toMatchObject({ count: 2, total: "1250.30", data: [{ id: mainExpense }] });
    for (const q of ["purchase", "balaji", "REF-001"]) {
      const matches = await api("get", "/expenses")
        .query({ ...filters, q })
        .expect(200);
      expect(matches.body.data.some((row: { id: string }) => row.id === mainExpense)).toBe(true);
    }
    const unspecified = await api("get", "/expenses")
      .query({ paymentMethod: "UNSPECIFIED" })
      .expect(200);
    expect(unspecified.body).toMatchObject({ count: 1, total: "30.05" });
  });

  it("calculates summaries, comparisons, trend, categories and payments", async () => {
    const query = { range: "custom", from: today, to: today };
    const totals = await api("get", "/summary").query(query).expect(200);
    expect(totals.body.selected).toMatchObject({
      total: "1250.30",
      count: 2,
      period: { from: today, to: today },
    });
    expect(totals.body.comparison).toMatchObject({ total: "30.05", percentChange: "4060.7" });
    const analytics = await api("get", "/analytics")
      .query({ ...query, q: "feed" })
      .expect(200);
    expect(analytics.body).toMatchObject({
      total: "1250.30",
      grain: "day",
      trend: [{ date: today, total: "1250.30" }],
      categories: [{ id: feed, name: "Feed", percentage: "100.0" }],
      highestCategories: [{ id: feed, total: "1250.30" }],
      paymentMethods: [{ method: "UPI", total: "1250.30" }],
    });
    const all = await api("get", "/analytics").expect(200);
    expect(all.body).toMatchObject({ grain: "month", total: "1280.35" });
    expect(all.body.paymentMethods).toContainEqual({ method: null, total: "30.05" });
    const withGap = await api("get", "/analytics")
      .query({ ...query, to: "2026-03-02" })
      .expect(200);
    expect(withGap.body.trend).toEqual([
      { date: today, total: "1250.30" },
      { date: "2026-03-02", total: "0.00" },
    ]);
  });

  it("exports all matching rows, escapes spreadsheet formulas and returns printable totals", async () => {
    const csv = await api("get", "/export").query({ q: "REF-001", pageSize: 1 }).expect(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain('"1250.10"');
    expect(csv.text).toContain("'=2+2");
    expect(csv.text).toContain('""quoted"",\nnext line');
    expect(csv.text).not.toContain("Feed Transport");
    const report = await api("get", "/export").query({ format: "report", categoryId: feed }).expect(200);
    expect(report.body).toMatchObject({ tenantName: "Expense test " + suffix, total: "1250.30" });
    expect(report.body.categories).toHaveLength(1);
    expect(report.body.data).toHaveLength(2);
  });

  it("denies cross-tenant reads, writes, aggregates and exports", async () => {
    for (const token of [other]) {
      const list = await api("get", "/expenses", token).expect(200);
      expect(list.body.count).toBe(0);
      expect((await api("get", "/summary", token).expect(200)).body.selected.total).toBe("0.00");
      expect((await api("get", "/analytics", token).expect(200)).body.total).toBe("0.00");
      expect(
        (await api("get", "/export", token).query({ format: "report" }).expect(200)).body.data
      ).toEqual([]);
      expect((await api("get", "/export", token).expect(200)).text).not.toContain("Client A Feed Purchase");
      await api("post", "/expenses", token).send(input(feed)).expect(400);
      await api("get", "/expenses/" + mainExpense, token).expect(404);
      await api("patch", "/expenses/" + mainExpense, token)
        .send({ amount: "10.00" })
        .expect(404);
      await api("delete", "/expenses/" + mainExpense, token).expect(404);
      await api("patch", "/categories/" + feed, token)
        .send({ name: "Other Name" })
        .expect(404);
    }
    await api("patch", "/expenses/" + mainExpense)
      .send({ categoryId: foreignCategory })
      .expect(400);
  });

  it("preserves history across renaming and deactivation and excludes soft-deleted rows", async () => {
    await api("patch", "/categories/" + feed)
      .send({ name: "Diesel Fuel" })
      .expect(409);
    const category = await api("patch", "/categories/" + feed)
      .send({ name: "Feed supplies", isActive: false })
      .expect(200);
    expect(category.body).toMatchObject({ expenseCount: 2, isActive: false });
    await api("post", "/expenses").send(input(feed)).expect(400);
    const suggestions = await api("get", "/suggestions")
      .query({ kind: "category", q: "Feed supplies" })
      .expect(200);
    expect(suggestions.body).toEqual({ data: [], canCreate: false });
    const edited = await api("patch", "/expenses/" + mainExpense)
      .send({ amount: "25.10", notes: "Edited" })
      .expect(200);
    expect(edited.body).toMatchObject({
      amount: "25.10",
      category: { name: "Feed supplies", isActive: false },
    });
    expect((await api("get", "/summary").expect(200)).body.selected.total).toBe("55.35");
    await api("delete", "/expenses/" + mainExpense).expect(204);
    await api("get", "/expenses/" + mainExpense).expect(404);
    const deleted = await prisma.expense.findUniqueOrThrow({ where: { id: mainExpense } });
    expect(deleted.deletedAt).toBeInstanceOf(Date);
    expect(deleted.deletedBy).toBe(deleted.createdBy);
    const list = await api("get", "/expenses").expect(200);
    expect(list.body).toMatchObject({ total: "30.25", count: 2 });
    const title = await api("get", "/suggestions").query({ kind: "title", q: "purchase" }).expect(200);
    expect(title.body.data).toEqual([]);
    const audit = await prisma.auditLog.findMany({
      where: { tenantId, entity: "Expense", entityId: mainExpense },
      orderBy: { timestamp: "asc" },
    });
    expect(audit.map((event) => event.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it("uses Kolkata calendar boundaries with Monday weeks", () => {
    const periods = expensePeriods(new Date("2026-05-31T18:30:00Z"));
    expect(isoDate(periods.today.start)).toBe("2026-06-01");
    expect(isoDate(periods.yesterday.start)).toBe("2026-05-31");
    expect(isoDate(periods.thisWeek.start)).toBe("2026-06-01");
    expect(isoDate(periods.lastMonth.end)).toBe("2026-05-31");
  });
});
