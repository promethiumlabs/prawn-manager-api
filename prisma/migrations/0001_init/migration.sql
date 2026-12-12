-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'MASTER', 'FARM_USER');

-- CreateEnum
CREATE TYPE "MovementKind" AS ENUM ('Receive', 'Supply');

-- CreateEnum
CREATE TYPE "ConfigType" AS ENUM ('FEED_CODE', 'FEEDING_TIMING');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE');

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "username" VARCHAR(64) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "is_tenant_owner" BOOLEAN NOT NULL DEFAULT false,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMPTZ(6),
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "family_id" UUID NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmers" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "farmers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farms" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farmer_id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "location" VARCHAR(255) NOT NULL,
    "owner" VARCHAR(128) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "farms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ponds" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "farmer_id" UUID NOT NULL,
    "number" VARCHAR(64) NOT NULL,
    "wsa" DECIMAL(8,2) NOT NULL,
    "stocking" INTEGER NOT NULL,
    "density" DECIMAL(8,2) NOT NULL,
    "stocking_date" DATE NOT NULL,
    "water_source" VARCHAR(64) NOT NULL,
    "water_other" VARCHAR(255) NOT NULL DEFAULT '',
    "salinity" VARCHAR(64) NOT NULL,
    "soil" VARCHAR(64) NOT NULL,
    "soil_other" VARCHAR(255) NOT NULL DEFAULT '',
    "preparation" JSONB NOT NULL DEFAULT '{}',
    "water_preparation" JSONB NOT NULL DEFAULT '{}',
    "deleted_at" TIMESTAMPTZ(6),
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ponds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farmer_selections" (
    "farmer_id" UUID NOT NULL,
    "farm_id" UUID,
    "pond_id" UUID,
    "last_date" DATE,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "farmer_selections_pkey" PRIMARY KEY ("farmer_id")
);

-- CreateTable
CREATE TABLE "configurations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type" "ConfigType" NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "time" VARCHAR(10),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configuration_assignments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "configuration_id" UUID NOT NULL,
    "farmer_id" UUID,
    "pond_id" UUID,

    CONSTRAINT "configuration_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farmer_id" UUID NOT NULL,
    "pond_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantities" JSONB NOT NULL,
    "feed_code_id" UUID,
    "editor" VARCHAR(128) NOT NULL,
    "edited" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tray_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farmer_id" UUID NOT NULL,
    "pond_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "quantities" JSONB NOT NULL,
    "editor" VARCHAR(128) NOT NULL,
    "edited" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tray_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sampling_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farmer_id" UUID NOT NULL,
    "pond_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "previous" DECIMAL(8,2) NOT NULL,
    "present" DECIMAL(8,2) NOT NULL,
    "weight_gain" DECIMAL(8,2) NOT NULL,
    "adg" DECIMAL(6,3) NOT NULL,
    "sr" DECIMAL(5,2) NOT NULL,
    "biomass" DECIMAL(10,2) NOT NULL,
    "total_feed" DECIMAL(10,2) NOT NULL,
    "fcr" DECIMAL(6,3) NOT NULL,
    "editor" VARCHAR(128) NOT NULL,
    "edited" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sampling_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "unit" VARCHAR(32) NOT NULL DEFAULT 'kg',
    "stock" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "low_stock" DECIMAL(12,2) NOT NULL DEFAULT 100,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "farmer_id" UUID,
    "quantity" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "kind" "MovementKind" NOT NULL,
    "created" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "actor_tenant_id" UUID,
    "actor_user_id" UUID,
    "impersonated_user_id" UUID,
    "editor" VARCHAR(128) NOT NULL,
    "entity" VARCHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" "AuditAction" NOT NULL,
    "timestamp" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "users_tenant_id_role_idx" ON "users"("tenant_id", "role");

-- CreateIndex
CREATE INDEX "users_username_idx" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_id_tenant_id_key" ON "users"("id", "tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "farmers_user_id_key" ON "farmers"("user_id");

-- CreateIndex
CREATE INDEX "farmers_tenant_id_idx" ON "farmers"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "farmers_user_id_tenant_id_key" ON "farmers"("user_id", "tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "farmers_id_tenant_id_key" ON "farmers"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "farms_tenant_id_farmer_id_idx" ON "farms"("tenant_id", "farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "farms_id_tenant_id_key" ON "farms"("id", "tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "farms_id_farmer_id_key" ON "farms"("id", "farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "farms_id_farmer_id_tenant_id_key" ON "farms"("id", "farmer_id", "tenant_id");

-- CreateIndex
CREATE INDEX "ponds_tenant_id_farm_id_idx" ON "ponds"("tenant_id", "farm_id");

-- CreateIndex
CREATE INDEX "ponds_tenant_id_farmer_id_idx" ON "ponds"("tenant_id", "farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "ponds_id_tenant_id_key" ON "ponds"("id", "tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "ponds_id_farm_id_key" ON "ponds"("id", "farm_id");

-- CreateIndex
CREATE UNIQUE INDEX "ponds_id_farmer_id_tenant_id_key" ON "ponds"("id", "farmer_id", "tenant_id");

-- CreateIndex
CREATE INDEX "configurations_tenant_id_type_active_idx" ON "configurations"("tenant_id", "type", "active");

-- CreateIndex
CREATE UNIQUE INDEX "configurations_id_tenant_id_key" ON "configurations"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "configuration_assignments_tenant_id_configuration_id_idx" ON "configuration_assignments"("tenant_id", "configuration_id");

-- CreateIndex
CREATE INDEX "configuration_assignments_tenant_id_farmer_id_idx" ON "configuration_assignments"("tenant_id", "farmer_id");

-- CreateIndex
CREATE INDEX "configuration_assignments_tenant_id_pond_id_idx" ON "configuration_assignments"("tenant_id", "pond_id");

-- CreateIndex
CREATE INDEX "feed_records_tenant_id_pond_id_date_idx" ON "feed_records"("tenant_id", "pond_id", "date");

-- CreateIndex
CREATE INDEX "feed_records_tenant_id_farmer_id_idx" ON "feed_records"("tenant_id", "farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "feed_records_pond_id_date_key" ON "feed_records"("pond_id", "date");

-- CreateIndex
CREATE INDEX "tray_records_tenant_id_pond_id_date_idx" ON "tray_records"("tenant_id", "pond_id", "date");

-- CreateIndex
CREATE INDEX "tray_records_tenant_id_farmer_id_idx" ON "tray_records"("tenant_id", "farmer_id");

-- CreateIndex
CREATE UNIQUE INDEX "tray_records_pond_id_date_key" ON "tray_records"("pond_id", "date");

-- CreateIndex
CREATE INDEX "sampling_records_tenant_id_pond_id_date_idx" ON "sampling_records"("tenant_id", "pond_id", "date");

-- CreateIndex
CREATE INDEX "sampling_records_tenant_id_farmer_id_idx" ON "sampling_records"("tenant_id", "farmer_id");

-- CreateIndex
CREATE INDEX "products_tenant_id_active_idx" ON "products"("tenant_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "products_tenant_id_code_key" ON "products"("tenant_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "products_id_tenant_id_key" ON "products"("id", "tenant_id");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_product_id_idx" ON "stock_movements"("tenant_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_farmer_id_idx" ON "stock_movements"("tenant_id", "farmer_id");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_entity_entity_id_idx" ON "audit_logs"("tenant_id", "entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_timestamp_idx" ON "audit_logs"("tenant_id", "timestamp");

-- CreateIndex
CREATE INDEX "audit_logs_actor_tenant_id_actor_user_id_idx" ON "audit_logs"("actor_tenant_id", "actor_user_id");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_impersonated_user_id_idx" ON "audit_logs"("tenant_id", "impersonated_user_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmers" ADD CONSTRAINT "farmers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmers" ADD CONSTRAINT "farmers_user_id_tenant_id_fkey" FOREIGN KEY ("user_id", "tenant_id") REFERENCES "users"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farms" ADD CONSTRAINT "farms_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farms" ADD CONSTRAINT "farms_farmer_id_tenant_id_fkey" FOREIGN KEY ("farmer_id", "tenant_id") REFERENCES "farmers"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponds" ADD CONSTRAINT "ponds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponds" ADD CONSTRAINT "ponds_farm_id_farmer_id_tenant_id_fkey" FOREIGN KEY ("farm_id", "farmer_id", "tenant_id") REFERENCES "farms"("id", "farmer_id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponds" ADD CONSTRAINT "ponds_farmer_id_tenant_id_fkey" FOREIGN KEY ("farmer_id", "tenant_id") REFERENCES "farmers"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_selections" ADD CONSTRAINT "farmer_selections_farmer_id_fkey" FOREIGN KEY ("farmer_id") REFERENCES "farmers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_selections" ADD CONSTRAINT "farmer_selections_farm_id_farmer_id_fkey" FOREIGN KEY ("farm_id", "farmer_id") REFERENCES "farms"("id", "farmer_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farmer_selections" ADD CONSTRAINT "farmer_selections_pond_id_farm_id_fkey" FOREIGN KEY ("pond_id", "farm_id") REFERENCES "ponds"("id", "farm_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configurations" ADD CONSTRAINT "configurations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuration_assignments" ADD CONSTRAINT "configuration_assignments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuration_assignments" ADD CONSTRAINT "configuration_assignments_configuration_id_tenant_id_fkey" FOREIGN KEY ("configuration_id", "tenant_id") REFERENCES "configurations"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuration_assignments" ADD CONSTRAINT "configuration_assignments_farmer_id_tenant_id_fkey" FOREIGN KEY ("farmer_id", "tenant_id") REFERENCES "farmers"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuration_assignments" ADD CONSTRAINT "configuration_assignments_pond_id_tenant_id_fkey" FOREIGN KEY ("pond_id", "tenant_id") REFERENCES "ponds"("id", "tenant_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_records" ADD CONSTRAINT "feed_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_records" ADD CONSTRAINT "feed_records_pond_id_farmer_id_tenant_id_fkey" FOREIGN KEY ("pond_id", "farmer_id", "tenant_id") REFERENCES "ponds"("id", "farmer_id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_records" ADD CONSTRAINT "feed_records_feed_code_id_tenant_id_fkey" FOREIGN KEY ("feed_code_id", "tenant_id") REFERENCES "configurations"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tray_records" ADD CONSTRAINT "tray_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tray_records" ADD CONSTRAINT "tray_records_pond_id_farmer_id_tenant_id_fkey" FOREIGN KEY ("pond_id", "farmer_id", "tenant_id") REFERENCES "ponds"("id", "farmer_id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sampling_records" ADD CONSTRAINT "sampling_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sampling_records" ADD CONSTRAINT "sampling_records_pond_id_farmer_id_tenant_id_fkey" FOREIGN KEY ("pond_id", "farmer_id", "tenant_id") REFERENCES "ponds"("id", "farmer_id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_tenant_id_fkey" FOREIGN KEY ("product_id", "tenant_id") REFERENCES "products"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farmer_id_tenant_id_fkey" FOREIGN KEY ("farmer_id", "tenant_id") REFERENCES "farmers"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_actor_tenant_id_fkey" FOREIGN KEY ("actor_user_id", "actor_tenant_id") REFERENCES "users"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_impersonated_user_id_tenant_id_fkey" FOREIGN KEY ("impersonated_user_id", "tenant_id") REFERENCES "users"("id", "tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ============================================================================
-- Custom PostgreSQL Constraints & Partial Unique Indexes
-- ============================================================================


-- 1. Tenant Owner: Exactly at most one owner MASTER per tenant
CREATE UNIQUE INDEX "uq_one_tenant_owner_per_tenant" 
ON "users" ("tenant_id") 
WHERE "is_tenant_owner" = true;

-- 2. Configuration Assignments: Exactly one target per row (farmer OR pond)
ALTER TABLE "configuration_assignments" 
ADD CONSTRAINT "chk_assignment_single_target" 
CHECK (
  ("farmer_id" IS NOT NULL AND "pond_id" IS NULL) OR 
  ("farmer_id" IS NULL AND "pond_id" IS NOT NULL)
);

-- 3. Configuration Assignments: Prevent duplicate targets per configuration
CREATE UNIQUE INDEX "uq_config_farmer_assignment" 
ON "configuration_assignments" ("configuration_id", "farmer_id") 
WHERE "farmer_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_config_pond_assignment" 
ON "configuration_assignments" ("configuration_id", "pond_id") 
WHERE "pond_id" IS NOT NULL;

-- 4. Farmer Selection: Prevent pond selection without a farm
ALTER TABLE "farmer_selections" 
ADD CONSTRAINT "chk_selection_pond_requires_farm" 
CHECK ("pond_id" IS NULL OR "farm_id" IS NOT NULL);

-- 5. Audit Log: Automated events must have both actor IDs NULL or both NOT NULL
ALTER TABLE "audit_logs" 
ADD CONSTRAINT "chk_audit_actor_pair" 
CHECK (
  ("actor_user_id" IS NULL AND "actor_tenant_id" IS NULL) OR 
  ("actor_user_id" IS NOT NULL AND "actor_tenant_id" IS NOT NULL)
);

