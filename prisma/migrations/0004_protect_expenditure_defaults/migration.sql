BEGIN;

CREATE TYPE "ExpenseCategorySystemKey" AS ENUM (
  'DIRECT_EXPENSES', 'INDIRECT_EXPENSES', 'CAPITAL_EXPENSES', 'FINANCIAL_EXPENSES', 'OTHER_EXPENSES'
);

ALTER TABLE "expense_categories" ADD COLUMN "system_key" "ExpenseCategorySystemKey";

CREATE UNIQUE INDEX "expense_categories_tenant_id_system_key_key"
  ON "expense_categories"("tenant_id", "system_key");

-- Adopt existing name conflicts in place. Expense links and historical rows are preserved.
WITH defaults AS (
  SELECT key, initcap(replace(key::text, '_', ' ')) AS label
  FROM unnest(enum_range(NULL::"ExpenseCategorySystemKey")) AS key
)
UPDATE "expense_categories" AS category
SET "system_key" = defaults.key, "name" = defaults.label, "is_active" = true, "updated" = now()
FROM defaults
WHERE category."normalized_name" = lower(defaults.label);

ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_system_identity_check" CHECK (
  CASE WHEN "system_key" IS NULL THEN
    "normalized_name" NOT IN ('direct expenses', 'indirect expenses', 'capital expenses', 'financial expenses', 'other expenses')
    AND lower(btrim(regexp_replace("name", '[[:space:]]+', ' ', 'g')))
      NOT IN ('direct expenses', 'indirect expenses', 'capital expenses', 'financial expenses', 'other expenses')
  ELSE
    "is_active"
    AND "name" = initcap(replace("system_key"::text, '_', ' '))
    AND "normalized_name" = lower("name")
  END
);

CREATE FUNCTION "provision_expense_category_defaults"(target_tenant uuid) RETURNS void
LANGUAGE sql SET search_path FROM CURRENT AS $$
  INSERT INTO "expense_categories" ("id", "tenant_id", "name", "normalized_name", "system_key", "updated")
  SELECT gen_random_uuid(), target_tenant, label, lower(label), key, now()
  FROM (
    SELECT key, initcap(replace(key::text, '_', ' ')) AS label
    FROM unnest(enum_range(NULL::"ExpenseCategorySystemKey")) AS key
  ) AS defaults
  ON CONFLICT ("tenant_id", "system_key") DO NOTHING;
$$;

SELECT "provision_expense_category_defaults"("id") FROM "tenants";

CREATE FUNCTION "provision_new_tenant_expense_categories"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM "provision_expense_category_defaults"(NEW."id");
  RETURN NEW;
END;
$$;

CREATE TRIGGER "tenants_provision_expense_categories"
AFTER INSERT ON "tenants" FOR EACH ROW EXECUTE FUNCTION "provision_new_tenant_expense_categories"();

-- A whole-tenant deletion may clean up categories. Existing expense relationships still restrict deletion.
ALTER TABLE "expense_categories" DROP CONSTRAINT "expense_categories_tenant_id_fkey";
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION "protect_expense_category_defaults"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."system_key" IS NOT NULL AND EXISTS (SELECT 1 FROM "tenants" WHERE "id" = OLD."tenant_id") THEN
      RAISE EXCEPTION 'System default expenditure categories cannot be deleted' USING ERRCODE = '23514';
    END IF;
    IF OLD."system_key" IS NULL AND NOT EXISTS (SELECT 1 FROM "tenants" WHERE "id" = OLD."tenant_id") THEN
      RAISE EXCEPTION 'Tenant still owns custom expenditure categories' USING ERRCODE = '23503';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."system_key" IS NOT NULL OR NEW."system_key" IS DISTINCT FROM OLD."system_key" THEN
    RAISE EXCEPTION 'System default expenditure categories cannot be modified' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "expense_categories_protect_defaults"
BEFORE UPDATE OR DELETE ON "expense_categories" FOR EACH ROW EXECUTE FUNCTION "protect_expense_category_defaults"();

COMMIT;
