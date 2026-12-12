import { AuditAction, MovementKind, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type {
  CreateProductInput,
  UpdateProductInput,
  ListProductsQuery,
} from "./product.schema.js";
import type { ProductDTO } from "./product.types.js";

function formatProduct(product: any): ProductDTO {
  return {
    id: product.id,
    tenantId: product.tenantId,
    code: product.code,
    name: product.name,
    unit: product.unit,
    stock: product.stock.toString(),
    lowStock: product.lowStock.toString(),
    active: product.active,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

export class ProductService {
  /**
   * Create a new product.
   * If initialStock > 0, an initial Receive StockMovement ledger record is created atomically.
   */
  async createProduct(
    tenantId: string,
    actor: AuthenticatedUser,
    input: CreateProductInput
  ): Promise<ProductDTO> {
    return prisma.$transaction(async (tx) => {
      // Check duplicate code within tenant
      const existing = await tx.product.findFirst({
        where: {
          tenantId,
          code: {
            equals: input.code,
            mode: "insensitive",
          },
          deletedAt: null,
        },
      });

      if (existing) {
        const error = new Error(`Product with code '${input.code}' already exists in tenant`);
        (error as any).statusCode = 409;
        throw error;
      }

      const initialStockDec = new Prisma.Decimal(input.initialStock ?? 0);
      const lowStockDec = new Prisma.Decimal(input.lowStock ?? 0);

      const product = await tx.product.create({
        data: {
          tenantId,
          code: input.code,
          name: input.name,
          unit: input.unit,
          stock: initialStockDec,
          lowStock: lowStockDec,
          active: input.active ?? true,
        },
      });

      // If initial stock was provided, create initial Receive movement ledger
      if (initialStockDec.greaterThan(0)) {
        await tx.stockMovement.create({
          data: {
            tenantId,
            productId: product.id,
            farmerId: null,
            kind: MovementKind.Receive,
            quantity: initialStockDec,
            date: new Date(),
          },
        });
      }

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Product",
        entityId: product.id,
        action: AuditAction.CREATE,
        after: formatProduct(product),
      });

      return formatProduct(product);
    });
  }

  /**
   * List products in tenant.
   */
  async listProducts(
    tenantId: string,
    query: ListProductsQuery
  ): Promise<{ data: ProductDTO[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 50);
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {
      tenantId,
      deletedAt: null,
    };

    if (query.active !== undefined) {
      where.active = query.active;
    }

    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: "insensitive" } },
        { name: { contains: query.search, mode: "insensitive" } },
      ];
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: [{ name: "asc" }, { code: "asc" }],
        skip,
        take: limit,
      }),
      prisma.product.count({ where }),
    ]);

    let formatted = products.map(formatProduct);

    if (query.lowStockOnly) {
      formatted = formatted.filter(
        (p) => Number(p.stock) <= Number(p.lowStock)
      );
    }

    return {
      data: formatted,
      total,
      page,
      limit,
    };
  }

  /**
   * Get single product by ID.
   */
  async getProductById(productId: string, tenantId: string): Promise<ProductDTO> {
    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        tenantId,
        deletedAt: null,
      },
    });

    if (!product) {
      const error = new Error("Product not found");
      (error as any).statusCode = 404;
      throw error;
    }

    return formatProduct(product);
  }

  /**
   * Update product details.
   * Direct stock modification is prohibited.
   */
  async updateProduct(
    productId: string,
    tenantId: string,
    actor: AuthenticatedUser,
    input: UpdateProductInput
  ): Promise<ProductDTO> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
      });

      if (!existing) {
        const error = new Error("Product not found");
        (error as any).statusCode = 404;
        throw error;
      }

      if (input.code && input.code.toLowerCase() !== existing.code.toLowerCase()) {
        const duplicate = await tx.product.findFirst({
          where: {
            tenantId,
            code: {
              equals: input.code,
              mode: "insensitive",
            },
            deletedAt: null,
            id: { not: productId },
          },
        });

        if (duplicate) {
          const error = new Error(`Product with code '${input.code}' already exists in tenant`);
          (error as any).statusCode = 409;
          throw error;
        }
      }

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          code: input.code ?? existing.code,
          name: input.name ?? existing.name,
          unit: input.unit ?? existing.unit,
          lowStock: input.lowStock !== undefined ? new Prisma.Decimal(input.lowStock) : existing.lowStock,
          active: input.active !== undefined ? input.active : existing.active,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Product",
        entityId: updated.id,
        action: AuditAction.UPDATE,
        before: formatProduct(existing),
        after: formatProduct(updated),
      });

      return formatProduct(updated);
    });
  }

  /**
   * Soft delete product.
   */
  async deleteProduct(
    productId: string,
    tenantId: string,
    actor: AuthenticatedUser
  ): Promise<{ message: string }> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.product.findFirst({
        where: { id: productId, tenantId, deletedAt: null },
      });

      if (!existing) {
        const error = new Error("Product not found");
        (error as any).statusCode = 404;
        throw error;
      }

      const updated = await tx.product.update({
        where: { id: productId },
        data: {
          deletedAt: new Date(),
          active: false,
        },
      });

      await recordAudit(tx, {
        tenantId,
        actor,
        entity: "Product",
        entityId: productId,
        action: AuditAction.DELETE,
        before: formatProduct(existing),
        after: formatProduct(updated),
      });

      return { message: "Product deleted successfully" };
    });
  }
}

export const productService = new ProductService();
