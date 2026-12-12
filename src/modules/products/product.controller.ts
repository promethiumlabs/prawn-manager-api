import type { Request, Response, NextFunction } from "express";
import { productService } from "./product.service.js";
import {
  createProductSchema,
  updateProductSchema,
  listProductsQuerySchema,
} from "./product.schema.js";

export class ProductController {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const input = createProductSchema.parse(req.body);

      const result = await productService.createProduct(tenantId, user, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const query = listProductsQuerySchema.parse(req.query);

      const result = await productService.listProducts(tenantId, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;

      const result = await productService.getProductById(id, tenantId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;
      const input = updateProductSchema.parse(req.body);

      const result = await productService.updateProduct(id, tenantId, user, input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const user = req.user!;
      const tenantId = user.tenantId!;
      const id = req.params["id"] as string;

      const result = await productService.deleteProduct(id, tenantId, user);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}

export const productController = new ProductController();
