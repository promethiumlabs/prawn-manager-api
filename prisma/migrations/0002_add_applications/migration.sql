-- AlterEnum
ALTER TYPE "ConfigType" ADD VALUE IF NOT EXISTS 'APPLICATION';

-- AlterTable
ALTER TABLE "feed_records" ADD COLUMN IF NOT EXISTS "applications" JSONB NOT NULL DEFAULT '[]';

