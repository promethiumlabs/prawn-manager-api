import type { Request, Response, NextFunction } from "express";
import {
  categoryQuery,
  createCategoryInput,
  expenseInput,
  expenseListQuery,
  exportQuery,
  filterQuery,
  idSchema,
  suggestionsQuery,
  updateCategoryInput,
  updateExpenseInput,
} from "./expenditure.schema.js";
import * as records from "./expenditure.service.js";
import * as reports from "./expenditure.reports.js";

function handle(action: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await action(req, res);
    } catch (err) {
      next(err);
    }
  };
}

export const expenditureController = {
  list: handle(async (req, res) =>
    res.json(await reports.listExpenses(req.user!.tenantId, expenseListQuery.parse(req.query)))
  ),
  create: handle(async (req, res) =>
    res.status(201).json(await records.createExpense(req.user!, expenseInput.parse(req.body)))
  ),
  get: handle(async (req, res) =>
    res.json(await records.getExpense(req.user!.tenantId, idSchema.parse(req.params["id"])))
  ),
  update: handle(async (req, res) =>
    res.json(
      await records.updateExpense(
        req.user!,
        idSchema.parse(req.params["id"]),
        updateExpenseInput.parse(req.body)
      )
    )
  ),
  delete: handle(async (req, res) => {
    await records.deleteExpense(req.user!, idSchema.parse(req.params["id"]));
    res.status(204).end();
  }),
  categories: handle(async (req, res) =>
    res.json({
      data: await records.listCategories(req.user!.tenantId, categoryQuery.parse(req.query).q),
    })
  ),
  createCategory: handle(async (req, res) =>
    res
      .status(201)
      .json(await records.createCategory(req.user!, createCategoryInput.parse(req.body).name))
  ),
  updateCategory: handle(async (req, res) =>
    res.json(
      await records.updateCategory(
        req.user!,
        idSchema.parse(req.params["id"]),
        updateCategoryInput.parse(req.body)
      )
    )
  ),
  summary: handle(async (req, res) =>
    res.json(await reports.getSummary(req.user!.tenantId, filterQuery.parse(req.query)))
  ),
  analytics: handle(async (req, res) =>
    res.json(await reports.getAnalytics(req.user!.tenantId, filterQuery.parse(req.query)))
  ),
  suggestions: handle(async (req, res) => {
    const { kind, q } = suggestionsQuery.parse(req.query);
    res.json(await records.suggestions(req.user!.tenantId, kind, q));
  }),
  export: handle(async (req, res) => {
    const { format, ...filter } = exportQuery.parse(req.query);
    const result = await reports.exportExpenses(req.user!.tenantId, filter, format);
    if ("csv" in result) {
      res.attachment("expenditure.csv").type("text/csv").send(result.csv);
    } else {
      res.json(result);
    }
  }),
};
