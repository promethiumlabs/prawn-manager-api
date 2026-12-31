import { AuditAction, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { recordAudit } from "../audit/audit.service.js";
import { asDate, isoDate } from "./expenditure.dates.js";
import {
  normalizeName,
  type CategoryUpdate,
  type ExpenseInput,
  type ExpenseUpdate,
} from "./expenditure.schema.js";

const normalized = (value: string) => normalizeName(value).toLowerCase();
const error = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });
const categorySelect = { id: true, name: true, isActive: true, systemKey: true } as const;
type CategoryRef = Prisma.ExpenseCategoryGetPayload<{ select: typeof categorySelect }>;
const readExpense = {
  include: { category: { select: categorySelect } },
} satisfies Prisma.ExpenseDefaultArgs;
type ExpenseRow = Prisma.ExpenseGetPayload<typeof readExpense>;

export { readExpense };
export function expenseDto(row: ExpenseRow) {
  return {
    id: row.id,
    category: row.category,
    expenseDate: isoDate(row.expenseDate),
    title: row.title,
    amount: row.amount.toFixed(2),
    paymentMethod: row.paymentMethod,
    paidTo: row.paidTo,
    referenceNumber: row.referenceNumber,
    notes: row.notes,
  };
}

type Transaction = Prisma.TransactionClient;
async function existingExpense(tx: Transaction, tenantId: string, id: string) {
  const row = await tx.expense.findFirst({
    where: { id, tenantId, deletedAt: null },
    ...readExpense,
  });
  if (!row) throw error(404, "Expense not found");
  return row;
}

async function lockExpense(tx: Transaction, tenantId: string, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM expenses WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid
      AND deleted_at IS NULL FOR UPDATE`;
  if (!rows.length) throw error(404, "Expense not found");
}

async function requireActiveCategory(tx: Transaction, tenantId: string, id: string) {
  // Hold a shared row lock until the write commits so deactivation cannot race this check.
  const rows = await tx.$queryRaw<{ is_active: boolean }[]>`
    SELECT is_active FROM expense_categories
    WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR SHARE`;
  if (!rows[0]?.is_active) throw error(400, "Select an active category in your workspace");
}

export async function getExpense(tenantId: string, id: string) {
  return expenseDto(await existingExpense(prisma, tenantId, id));
}

export async function createExpense(actor: AuthenticatedUser, input: ExpenseInput) {
  return prisma.$transaction(async (tx) => {
    await requireActiveCategory(tx, actor.tenantId, input.categoryId);
    const row = await tx.expense.create({
      data: {
        ...input,
        expenseDate: asDate(input.expenseDate),
        paymentMethod: input.paymentMethod ?? null,
        paidTo: input.paidTo ?? null,
        referenceNumber: input.referenceNumber ?? null,
        notes: input.notes ?? null,
        tenantId: actor.tenantId,
        createdBy: actor.id,
        updatedBy: actor.id,
      },
      ...readExpense,
    });
    await recordAudit(tx, {
      tenantId: actor.tenantId,
      actor,
      entity: "Expense",
      entityId: row.id,
      action: AuditAction.CREATE,
      after: row,
    });
    return expenseDto(row);
  });
}

export async function updateExpense(actor: AuthenticatedUser, id: string, input: ExpenseUpdate) {
  return prisma.$transaction(async (tx) => {
    await lockExpense(tx, actor.tenantId, id);
    const before = await existingExpense(tx, actor.tenantId, id);
    if (input.categoryId && before.categoryId !== input.categoryId) {
      await requireActiveCategory(tx, actor.tenantId, input.categoryId);
    }
    const row = await tx.expense.update({
      where: { id, tenantId: actor.tenantId },
      data: {
        ...(input.expenseDate !== undefined && { expenseDate: asDate(input.expenseDate) }),
        ...(input.categoryId !== undefined && { categoryId: input.categoryId }),
        ...(input.title !== undefined && { title: input.title }),
        ...(input.amount !== undefined && { amount: input.amount }),
        ...(input.paymentMethod !== undefined && { paymentMethod: input.paymentMethod }),
        ...(input.paidTo !== undefined && { paidTo: input.paidTo }),
        ...(input.referenceNumber !== undefined && { referenceNumber: input.referenceNumber }),
        ...(input.notes !== undefined && { notes: input.notes }),
        updatedBy: actor.id,
      },
      ...readExpense,
    });
    await recordAudit(tx, {
      tenantId: actor.tenantId,
      actor,
      entity: "Expense",
      entityId: id,
      action: AuditAction.UPDATE,
      before,
      after: row,
    });
    return expenseDto(row);
  });
}

export async function deleteExpense(actor: AuthenticatedUser, id: string) {
  await prisma.$transaction(async (tx) => {
    await lockExpense(tx, actor.tenantId, id);
    const before = await existingExpense(tx, actor.tenantId, id);
    const after = await tx.expense.update({
      where: { id, tenantId: actor.tenantId },
      data: { deletedAt: new Date(), deletedBy: actor.id, updatedBy: actor.id },
    });
    await recordAudit(tx, {
      tenantId: actor.tenantId,
      actor,
      entity: "Expense",
      entityId: id,
      action: AuditAction.DELETE,
      before,
      after,
    });
  });
}

export async function listCategories(tenantId: string, q?: string) {
  const rows = await prisma.expenseCategory.findMany({
    where: {
      tenantId,
      ...(q && { normalizedName: { contains: normalized(q).replace(/[\\%_]/g, "\\$&") } }),
    },
    orderBy: [{ isActive: "desc" }, { normalizedName: "asc" }],
    select: {
      ...categorySelect,
      _count: { select: { expenses: { where: { deletedAt: null } } } },
    },
  });
  return rows.map(({ _count, ...row }) => ({ ...row, expenseCount: _count.expenses }));
}

function categoryConflict(cause: unknown): never {
  if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === "P2002") {
    throw error(409, "A category with this name already exists");
  }
  throw cause;
}

async function requireCustomName(tx: Transaction, tenantId: string, normalizedName: string) {
  const system = await tx.expenseCategory.findFirst({
    where: { tenantId, normalizedName, systemKey: { not: null } },
    select: { id: true },
  });
  if (system) throw error(409, "This name is reserved for a system default category");
}

export async function createCategory(actor: AuthenticatedUser, name: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const normalizedName = normalized(name);
      await requireCustomName(tx, actor.tenantId, normalizedName);
      const row = await tx.expenseCategory.create({
        data: { tenantId: actor.tenantId, name, normalizedName },
      });
      await recordAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        entity: "ExpenseCategory",
        entityId: row.id,
        action: AuditAction.CREATE,
        after: row,
      });
      return { id: row.id, name: row.name, isActive: row.isActive, systemKey: row.systemKey, expenseCount: 0 };
    });
  } catch (cause) {
    categoryConflict(cause);
  }
}

export async function updateCategory(actor: AuthenticatedUser, id: string, input: CategoryUpdate) {
  try {
    return await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM expense_categories WHERE id = ${id}::uuid AND tenant_id = ${actor.tenantId}::uuid
        FOR UPDATE`;
      if (!rows.length) throw error(404, "Expense category not found");
      const before = await tx.expenseCategory.findUniqueOrThrow({
        where: { id, tenantId: actor.tenantId },
      });
      if (before.systemKey) throw error(403, "System default categories cannot be modified");
      const normalizedName = input.name === undefined ? undefined : normalized(input.name);
      if (normalizedName) await requireCustomName(tx, actor.tenantId, normalizedName);
      const row = await tx.expenseCategory.update({
        where: { id, tenantId: actor.tenantId },
        data: {
          ...(input.name !== undefined && normalizedName && { name: input.name, normalizedName }),
          ...(input.isActive !== undefined && { isActive: input.isActive }),
        },
        include: { _count: { select: { expenses: { where: { deletedAt: null } } } } },
      });
      await recordAudit(tx, {
        tenantId: actor.tenantId,
        actor,
        entity: "ExpenseCategory",
        entityId: id,
        action: AuditAction.UPDATE,
        before,
        after: row,
      });
      return {
        id: row.id, name: row.name, isActive: row.isActive, systemKey: row.systemKey,
        expenseCount: row._count.expenses,
      };
    });
  } catch (cause) {
    categoryConflict(cause);
  }
}

export async function suggestions(tenantId: string, kind: "category" | "title" | "paidTo", query = "") {
  const q = normalized(query);
  if (kind === "category") {
    const rows = await prisma.$queryRaw<{ id: string; label: string; systemKey: CategoryRef["systemKey"] }[]>`
      SELECT c.id, c.name AS label, c.system_key AS "systemKey" FROM expense_categories c
      WHERE c.tenant_id = ${tenantId}::uuid AND c.is_active AND position(${q} in c.normalized_name) > 0
      ORDER BY (left(c.normalized_name, length(${q})) = ${q}) DESC,
        (c.system_key IS NOT NULL AND ${q} = '') DESC,
        (SELECT max(e.created) FROM expenses e WHERE e.tenant_id = c.tenant_id AND e.category_id = c.id
          AND e.deleted_at IS NULL) DESC NULLS LAST,
        c.normalized_name
      LIMIT 12`;
    const exact = q
      ? await prisma.expenseCategory.findUnique({
          where: { tenantId_normalizedName: { tenantId, normalizedName: q } },
          select: { id: true, isActive: true },
        })
      : null;
    return { data: rows, canCreate: Boolean(q && !exact) };
  }

  const column = kind === "title" ? Prisma.sql`title` : Prisma.sql`paid_to`;
  const data = await prisma.$queryRaw<{ label: string; category: CategoryRef | null }[]>`
    WITH matches AS (
      SELECT DISTINCT ON (lower(${column})) ${column} AS label, created, category_id,
        count(*) OVER (PARTITION BY lower(${column})) AS uses
      FROM expenses WHERE tenant_id = ${tenantId}::uuid AND deleted_at IS NULL AND ${column} IS NOT NULL
        AND position(${q} in lower(${column})) > 0
      ORDER BY lower(${column}), created DESC, id DESC
    )
    SELECT matches.label, CASE WHEN c.id IS NOT NULL THEN jsonb_build_object(
      'id', c.id, 'name', c.name, 'isActive', c.is_active, 'systemKey', c.system_key
    ) END AS category
    FROM matches LEFT JOIN expense_categories c
      ON ${kind === "title"} AND c.id = matches.category_id AND c.tenant_id = ${tenantId}::uuid AND c.is_active
    ORDER BY (left(lower(label), length(${q})) = ${q}) DESC, uses DESC, matches.created DESC, label
    LIMIT 12`;
  return {
    data: data.map(({ label, category }) => ({ label, ...(category && { category }) })),
    canCreate: false,
  };
}
