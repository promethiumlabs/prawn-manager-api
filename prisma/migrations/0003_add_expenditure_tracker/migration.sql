BEGIN;

-- CreateEnum
CREATE TYPE "ExpensePaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'OTHER');

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "normalized_name" VARCHAR(256) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "title" VARCHAR(128) NOT NULL,
    "expense_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_method" "ExpensePaymentMethod",
    "paid_to" VARCHAR(128),
    "reference_number" VARCHAR(128),
    "notes" VARCHAR(2000),
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "deleted_by" UUID,
    "deleted_at" TIMESTAMPTZ(6),
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_tenant_id_normalized_name_key" ON "expense_categories"("tenant_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_id_tenant_id_key" ON "expense_categories"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_deleted_at_expense_date_id_idx" ON "expenses"("tenant_id", "deleted_at", "expense_date", "id");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_deleted_at_amount_expense_date_id_idx" ON "expenses"("tenant_id", "deleted_at", "amount", "expense_date", "id");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_category_id_deleted_at_expense_date_idx" ON "expenses"("tenant_id", "category_id", "deleted_at", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_tenant_id_deleted_at_payment_method_expense_date_idx" ON "expenses"("tenant_id", "deleted_at", "payment_method", "expense_date");

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_tenant_id_fkey" FOREIGN KEY ("category_id", "tenant_id") REFERENCES "expense_categories"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- PostgreSQL sorts numeric NaN above finite amounts.
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive"
  CHECK ("amount" > 0 AND "amount" <> 'NaN'::numeric);

COMMIT;
