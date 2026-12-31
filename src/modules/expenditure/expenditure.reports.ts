import { Prisma, type ExpensePaymentMethod } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import {
  displayPeriod,
  expensePeriods,
  isoDate,
  periodLength,
  precedingPeriod,
  resolvePeriod,
  type Period,
} from "./expenditure.dates.js";
import type { ExpenseSort, ReportFilter } from "./expenditure.schema.js";
import { expenseDto, readExpense } from "./expenditure.service.js";

const amount = (value: Prisma.Decimal | null) => value?.toFixed(2) ?? "0.00";
const snapshot = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead } as const;
const literal = (value: string) => value.replace(/[\\%_]/g, "\\$&");
const live = (tenantId: string) => ({ tenantId, deletedAt: null });
const dateWhere = (period: Period | null) =>
  period ? { expenseDate: { gte: period.start, lte: period.end } } : {};
const payment = (method: ReportFilter["paymentMethod"]) => (method === "UNSPECIFIED" ? null : method);
function expenseWhere(
  tenantId: string,
  filter: ReportFilter,
  period: Period | null
): Prisma.ExpenseWhereInput {
  const search = filter.q && { contains: literal(filter.q), mode: "insensitive" as const };
  return {
    ...live(tenantId),
    ...dateWhere(period),
    ...(filter.categoryId && { categoryId: filter.categoryId }),
    ...(filter.paymentMethod && { paymentMethod: payment(filter.paymentMethod) ?? null }),
    ...(search && { OR: [{ title: search }, { paidTo: search }, { referenceNumber: search }] }),
  };
}

function orderBy({ sort, direction }: ExpenseSort): Prisma.ExpenseOrderByWithRelationInput[] {
  if (sort === "amount") return [{ amount: direction }, { expenseDate: "desc" }, { id: "desc" }];
  return [{ expenseDate: direction }, { created: "desc" }, { id: "desc" }];
}

export async function listExpenses(
  tenantId: string,
  filter: ReportFilter & ExpenseSort & { page: number; pageSize: number }
) {
  const period = resolvePeriod(filter);
  const where = expenseWhere(tenantId, filter, period);
  return prisma.$transaction(async (tx) => {
    const totals = await tx.expense.aggregate({ where, _sum: { amount: true }, _count: true });
    const page = Math.min(filter.page, Math.max(1, Math.ceil(totals._count / filter.pageSize)));
    const rows = await tx.expense.findMany({
      where,
      skip: (page - 1) * filter.pageSize,
      take: filter.pageSize,
      orderBy: orderBy(filter),
      ...readExpense,
    });
    return {
      data: rows.map(expenseDto),
      page,
      pageSize: filter.pageSize,
      count: totals._count,
      total: amount(totals._sum.amount),
    };
  }, snapshot);
}

export async function getSummary(tenantId: string, filter: ReportFilter) {
  const periods = expensePeriods();
  const period = resolvePeriod(filter, periods);
  return prisma.$transaction(async (tx) => {
    const fixed = async (range: Period) => {
      const result = await tx.expense.aggregate({
        where: { ...live(tenantId), ...dateWhere(range) },
        _sum: { amount: true },
      });
      return { period: displayPeriod(range), total: amount(result._sum.amount) };
    };
    const [today, yesterday, thisWeek, thisMonth, total, previous] = await Promise.all([
      fixed(periods.today),
      fixed(periods.yesterday),
      fixed(periods.thisWeek),
      fixed(periods.thisMonth),
      tx.expense.aggregate({
        where: expenseWhere(tenantId, filter, period),
        _sum: { amount: true },
        _count: true,
      }),
      period &&
        tx.expense.aggregate({
          where: expenseWhere(tenantId, filter, precedingPeriod(period)),
          _sum: { amount: true },
        }),
    ]);
    const currentAmount = total._sum.amount ?? new Prisma.Decimal(0);
    const priorAmount = previous ? (previous._sum.amount ?? new Prisma.Decimal(0)) : null;
    const percentChange =
      priorAmount?.isPositive() && !priorAmount.isZero()
        ? currentAmount.minus(priorAmount).times(100).div(priorAmount).toFixed(1)
        : null;
    return {
      today,
      yesterday,
      thisWeek,
      thisMonth,
      selected: { period: displayPeriod(period), total: amount(currentAmount), count: total._count },
      comparison: period && {
        period: displayPeriod(precedingPeriod(period)),
        total: amount(priorAmount),
        percentChange,
      },
    };
  }, snapshot);
}

async function categoryTotals(
  tx: Prisma.TransactionClient,
  tenantId: string,
  where: Prisma.ExpenseWhereInput
) {
  const groups = await tx.expense.groupBy({
    by: ["categoryId"],
    where,
    _sum: { amount: true },
    orderBy: [{ _sum: { amount: "desc" } }, { categoryId: "asc" }],
  });
  const categories = await tx.expenseCategory.findMany({
    where: { tenantId, id: { in: groups.map((group) => group.categoryId) } },
    select: { id: true, name: true },
  });
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const overall = groups.reduce((sum, group) => sum.plus(group._sum.amount ?? 0), new Prisma.Decimal(0));
  return {
    total: amount(overall),
    categories: groups.map((group) => ({
      id: group.categoryId,
      name: names.get(group.categoryId)!,
      total: amount(group._sum.amount),
      percentage: group._sum.amount!.times(100).div(overall).toFixed(1),
    })),
  };
}

function trendFilter(tenantId: string, filter: ReportFilter, period: Period | null) {
  const clauses = [Prisma.sql`tenant_id = ${tenantId}::uuid`, Prisma.sql`deleted_at IS NULL`];
  if (period)
    clauses.push(
      Prisma.sql`expense_date BETWEEN ${isoDate(period.start)}::date AND ${isoDate(period.end)}::date`
    );
  if (filter.categoryId) clauses.push(Prisma.sql`category_id = ${filter.categoryId}::uuid`);
  if (filter.paymentMethod === "UNSPECIFIED") clauses.push(Prisma.sql`payment_method IS NULL`);
  else if (filter.paymentMethod)
    clauses.push(Prisma.sql`payment_method = ${filter.paymentMethod}::"ExpensePaymentMethod"`);
  if (filter.q) {
    const pattern = "%" + literal(filter.q) + "%";
    clauses.push(
      Prisma.sql`(title ILIKE ${pattern} OR paid_to ILIKE ${pattern} OR reference_number ILIKE ${pattern})`
    );
  }
  return Prisma.join(clauses, " AND ");
}

export async function getAnalytics(tenantId: string, filter: ReportFilter) {
  const period = resolvePeriod(filter);
  const where = expenseWhere(tenantId, filter, period);
  const days = period ? periodLength(period) : Infinity;
  const grain = days <= 31 ? "day" : days <= 120 ? "week" : "month";
  const interval = grain === "day" ? "1 day" : grain === "week" ? "1 week" : "1 month";
  return prisma.$transaction(async (tx) => {
    const [breakdown, payments, activity] = await Promise.all([
      categoryTotals(tx, tenantId, where),
      tx.expense.groupBy({
        by: ["paymentMethod"],
        where,
        _sum: { amount: true },
        orderBy: [{ _sum: { amount: "desc" } }, { paymentMethod: "asc" }],
      }),
      tx.$queryRaw<{ date: string; total: Prisma.Decimal }[]>`
        WITH spending AS (
          SELECT date_trunc(${grain}::text, expense_date::timestamp) AS bucket, sum(amount) AS total
          FROM expenses WHERE ${trendFilter(tenantId, filter, period)} GROUP BY 1
        ), bounds AS (
          SELECT
            coalesce(date_trunc(${grain}::text, ${period ? isoDate(period.start) : null}::date::timestamp), min(bucket)) AS first,
            coalesce(date_trunc(${grain}::text, ${period ? isoDate(period.end) : null}::date::timestamp), max(bucket)) AS last
          FROM spending HAVING count(*) > 0
        ), calendar AS (
          SELECT generate_series(
            first, CASE WHEN last <= first + interval '30 years' THEN last END, ${interval}::interval
          ) AS bucket FROM bounds
        )
        SELECT to_char(coalesce(spending.bucket, calendar.bucket), 'YYYY-MM-DD') AS date,
          coalesce(spending.total, 0) AS total
        FROM spending FULL JOIN calendar USING (bucket) ORDER BY 1`,
    ]);
    return {
      period: displayPeriod(period),
      grain,
      ...breakdown,
      highestCategories: breakdown.categories.slice(0, 5),
      paymentMethods: payments.map((group) => ({
        method: group.paymentMethod,
        total: amount(group._sum.amount),
      })),
      trend: activity.map((point) => ({ date: point.date, total: amount(point.total) })),
    };
  }, snapshot);
}

const paymentLabels: Record<ExpensePaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
  CARD: "Card",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

function csvCell(value: string | null) {
  const text = value ?? "";
  const safe = /^[\u0000-\u0020\u007f-\u009f\s\u200b-\u200f\ufeff]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)
    ? "'" + text
    : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export async function exportExpenses(
  tenantId: string,
  filter: ReportFilter & ExpenseSort,
  format: "csv" | "report"
) {
  const period = resolvePeriod(filter);
  const where = expenseWhere(tenantId, filter, period);
  if (format === "csv") {
    const rows = await prisma.expense.findMany({ where, ...readExpense, orderBy: orderBy(filter) });
    const header =
      "Expense date,Expense name,Category,Amount (INR),Payment method,Paid to,Reference number,Notes";
    const lines = rows.map((row) => {
      const e = expenseDto(row);
      return [
        e.expenseDate,
        e.title,
        e.category.name,
        e.amount,
        e.paymentMethod && paymentLabels[e.paymentMethod],
        e.paidTo,
        e.referenceNumber,
        e.notes,
      ]
        .map(csvCell)
        .join(",");
    });
    return { csv: "\uFEFF" + [header, ...lines].join("\r\n") + "\r\n" };
  }
  return prisma.$transaction(async (tx) => {
    const [tenant, breakdown, rows] = await Promise.all([
      tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }),
      categoryTotals(tx, tenantId, where),
      tx.expense.findMany({ where, ...readExpense, orderBy: orderBy(filter) }),
    ]);
    return {
      tenantName: tenant.name,
      generatedAt: new Date().toISOString(),
      period: displayPeriod(period),
      ...breakdown,
      data: rows.map(expenseDto),
    };
  }, snapshot);
}
