import { AuditAction, MovementKind, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type {
  CreateStockMovementInput,
  ListStockMovementsQuery,
} from "./inventory.schema.js";
import type {
  StockMovementDTO,
  InventorySummaryDTO,
} from "./inventory.types.js";

function formatMovement(m: any): StockMovementDTO {
  return {
    id: m.id,
    tenantId: m.tenantId,
    productId: m.productId,
    farmerId: m.farmerId,
    kind: m.kind,
    quantity: m.quantity.toString(),
    date: m.date,
    product: m.product
      ? {
          id: m.product.id,
          code: m.product.code,
          name: m.product.name,
          unit: m.product.unit,
        }
      : undefined,
    farmer: m.farmer
      ? {
          id: m.farmer.id,
          name: m.farmer.deletedAt
            ? `${m.farmer.user?.name ?? "Farmer"} (deleted)`
            : (m.farmer.user?.name ?? "Farmer"),
        }
      : null,
  };
}

export class InventoryService {
  /**
   * Record a stock movement with PostgreSQL row-level locking (SELECT ... FOR UPDATE).
   * Ensures atomic balance updates and prevents negative inventory or race conditions.
   */
  async recordMovement(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateStockMovementInput
  ): Promise<StockMovementDTO> {
    return prisma.$transaction(
      async (tx) => {
        // 1. Lock the product row for update within tenant context
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            tenant_id: string;
            stock: any;
            active: boolean;
            deleted_at: Date | null;
          }>
        >`
          SELECT id, tenant_id, stock, active, deleted_at 
          FROM products 
          WHERE id = ${input.productId}::uuid AND tenant_id = ${tenantId}::uuid
          FOR UPDATE
        `;

        const productRow = lockedRows?.[0];
        if (!productRow || productRow.deleted_at !== null) {
          const error = new Error("Product not found or has been deleted");
          (error as any).statusCode = 404;
          throw error;
        }

        if (!productRow.active) {
          const error = new Error("Cannot record movement for an inactive product");
          (error as any).statusCode = 400;
          throw error;
        }

        const currentStock = new Prisma.Decimal(productRow.stock.toString());
        const movementQty = new Prisma.Decimal(input.quantity);

        let newStock: Prisma.Decimal;

        // 2. Validate Farmer if provided
        if (input.farmerId) {
          const farmer = await tx.farmer.findFirst({
            where: { id: input.farmerId, tenantId, deletedAt: null },
          });
          if (!farmer) {
            const error = new Error("Target farmer not found or inactive in tenant");
            (error as any).statusCode = 404;
            throw error;
          }
        }

        // 3. Balance verification and calculation
        if (input.kind === MovementKind.Receive) {
          newStock = currentStock.plus(movementQty);
        } else if (input.kind === MovementKind.Supply) {
          if (currentStock.lessThan(movementQty)) {
            const error = new Error(
              `Insufficient stock: Available ${currentStock.toString()}, requested ${movementQty.toString()}`
            );
            (error as any).statusCode = 400;
            throw error;
          }
          newStock = currentStock.minus(movementQty);
        } else {
          const error = new Error(`Unsupported movement kind: ${input.kind}`);
          (error as any).statusCode = 400;
          throw error;
        }

        // 4. Update Product stock atomically
        const updatedProduct = await tx.product.update({
          where: { id: input.productId },
          data: { stock: newStock },
        });

        // 5. Insert StockMovement ledger entry
        const movement = await tx.stockMovement.create({
          data: {
            tenantId,
            productId: input.productId,
            farmerId: input.farmerId ?? null,
            kind: input.kind,
            quantity: movementQty,
            date: input.date,
          },
          include: {
            product: true,
            farmer: {
              include: {
                user: true,
              },
            },
          },
        });

        // 6. Record Audit Log
        await recordAudit(tx, {
          tenantId,
          actor,
          entity: "StockMovement",
          entityId: movement.id,
          action: AuditAction.CREATE,
          before: {
            productId: input.productId,
            previousStock: currentStock.toString(),
          },
          after: {
            movementId: movement.id,
            kind: input.kind,
            quantity: movementQty.toString(),
            newStock: updatedProduct.stock.toString(),
          },
        });

        return formatMovement(movement);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        timeout: 10000,
      }
    );
  }

  /**
   * Update the quantity of an existing Supply stock movement (e.g. editing initial stock).
   */
  async updateSupplyMovement(
    tenantId: string,
    actor: AuthenticatedUser,
    movementId: string,
    quantity: number
  ): Promise<StockMovementDTO | { deleted: true; id: string }> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.stockMovement.findFirst({
        where: { id: movementId, tenantId, kind: MovementKind.Supply },
      });
      if (!existing) {
        const error = new Error("Supply movement not found");
        (error as any).statusCode = 404;
        throw error;
      }

      const oldQty = new Prisma.Decimal(existing.quantity.toString());
      const newQty = new Prisma.Decimal(quantity);
      const diff = newQty.minus(oldQty);

      // Keep product stock consistent
      const product = await tx.product.findUnique({ where: { id: existing.productId } });
      if (product) {
        const currentStock = new Prisma.Decimal(product.stock.toString());
        const nextStock = Prisma.Decimal.max(new Prisma.Decimal(0), currentStock.minus(diff));
        await tx.product.update({
          where: { id: product.id },
          data: { stock: nextStock },
        });
      }

      if (newQty.lessThanOrEqualTo(0)) {
        await tx.stockMovement.delete({ where: { id: existing.id } });
        await recordAudit(tx, {
          tenantId,
          actor,
          entity: "StockMovement",
          entityId: existing.id,
          action: AuditAction.DELETE,
          before: { quantity: oldQty.toString() },
        });
        return { deleted: true, id: existing.id };
      }

      const updated = await tx.stockMovement.update({
        where: { id: existing.id },
        data: { quantity: newQty },
        include: {
          product: true,
          farmer: { include: { user: true } },
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "StockMovement",
        entityId: existing.id,
        action: AuditAction.UPDATE,
        before: { quantity: oldQty.toString() },
        after: { quantity: newQty.toString() },
      });

      return formatMovement(updated);
    });
  }

  /**
   * List stock movements (ledger history) with tenant and farmer scoping.
   */
  async listMovements(
    tenantId: string,
    actor: AuthenticatedUser,
    query: ListStockMovementsQuery
  ): Promise<{ data: StockMovementDTO[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 50);
    const skip = (page - 1) * limit;

    const where: Prisma.StockMovementWhereInput = {
      tenantId,
    };

    // Strict farmer scoping for FARM_USER
    if (actor.role === "FARM_USER") {
      if (!actor.farmerId) {
        const error = new Error("Farmer account is not associated with a farmer profile");
        (error as any).statusCode = 403;
        throw error;
      }
      where.farmerId = actor.farmerId;
    } else if (query.farmerId) {
      where.farmerId = query.farmerId;
    }

    if (query.productId) {
      where.productId = query.productId;
    }

    if (query.kind) {
      where.kind = query.kind;
    }

    if (query.startDate || query.endDate) {
      where.date = {};
      if (query.startDate) {
        where.date.gte = query.startDate;
      }
      if (query.endDate) {
        where.date.lte = query.endDate;
      }
    }

    const [movements, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        include: {
          product: true,
          farmer: {
            include: {
              user: true,
            },
          },
        },
        orderBy: [{ date: "desc" }, { created: "desc" }],
        skip,
        take: limit,
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return {
      data: movements.map(formatMovement),
      total,
      page,
      limit,
    };
  }

  /**
   * Get inventory summary across products with ledger aggregation.
   */
  async getInventorySummary(tenantId: string): Promise<InventorySummaryDTO[]> {
    const products = await prisma.product.findMany({
      where: {
        tenantId,
        deletedAt: null,
      },
      include: {
        movements: true,
      },
      orderBy: { name: "asc" },
    });

    return products.map((prod) => {
      let totalReceived = new Prisma.Decimal(0);
      let totalSupplied = new Prisma.Decimal(0);

      for (const m of prod.movements) {
        if (m.kind === MovementKind.Receive) {
          totalReceived = totalReceived.plus(m.quantity);
        } else if (m.kind === MovementKind.Supply) {
          totalSupplied = totalSupplied.plus(m.quantity);
        }
      }

      const currentStock = new Prisma.Decimal(prod.stock);
      const lowStock = new Prisma.Decimal(prod.lowStock);
      const isLowStock = currentStock.lessThanOrEqualTo(lowStock);

      return {
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        unit: prod.unit,
        totalReceived: totalReceived.toString(),
        totalSupplied: totalSupplied.toString(),
        currentStock: currentStock.toString(),
        lowStockThreshold: lowStock.toString(),
        isLowStock,
      };
    });
  }

  /**
   * Balance audit verification for a product:
   * Confirms Product.stock exactly equals total Received minus total Supplied.
   */
  async verifyProductBalance(
    productId: string,
    tenantId: string
  ): Promise<{
    matches: boolean;
    productStock: string;
    ledgerBalance: string;
    totalReceived: string;
    totalSupplied: string;
  }> {
    const product = await prisma.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      include: { movements: true },
    });

    if (!product) {
      const error = new Error("Product not found");
      (error as any).statusCode = 404;
      throw error;
    }

    let totalReceived = new Prisma.Decimal(0);
    let totalSupplied = new Prisma.Decimal(0);

    for (const m of product.movements) {
      if (m.kind === MovementKind.Receive) {
        totalReceived = totalReceived.plus(m.quantity);
      } else if (m.kind === MovementKind.Supply) {
        totalSupplied = totalSupplied.plus(m.quantity);
      }
    }

    const ledgerBalance = totalReceived.minus(totalSupplied);
    const productStock = new Prisma.Decimal(product.stock);

    return {
      matches: productStock.equals(ledgerBalance),
      productStock: productStock.toString(),
      ledgerBalance: ledgerBalance.toString(),
      totalReceived: totalReceived.toString(),
      totalSupplied: totalSupplied.toString(),
    };
  }
}

export const inventoryService = new InventoryService();
