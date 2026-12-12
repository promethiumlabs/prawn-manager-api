# Backup, Restore & Rollback Strategy

## 1. Recovery Objectives (Proposed Targets Requiring Business Approval)

- **RPO (Recovery Point Objective):** `<= 15 minutes` (using Point-in-Time Recovery / WAL archiving) or `<= 24 hours` if using daily snapshots only.
- **RTO (Recovery Time Objective):** `<= 1 hour` for restoring database service and redeploying the API.

*(These initial targets must be reviewed and approved by the business owner based on managed PostgreSQL plan selection.)*

## 2. Backup Procedures

### Automated Provider Backups (Recommended)
- Enable daily automated snapshots on your managed PostgreSQL provider.
- Enable **Point-in-Time Recovery (PITR)** / continuous WAL archiving if supported.
- **Recommended Retention:** 7–30 days of daily snapshots for Production; 7 days for Staging.
- Store backups encrypted at rest in a separate region or isolated storage account.

### Manual Pre-Migration Backup (`pg_dump`)
Before any production schema migration or maintenance window:

```bash
pg_dump "$DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="prawn_prod_pre_migration_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Verify the dump file is non-empty and readable before proceeding with migrations.

## 3. Restore Procedure

> **Warning:** Never restore a backup directly over a live database without verifying target `DATABASE_URL` and stopping API traffic first.

1. Stop or scale down API instances writing to the target database to prevent concurrent writes.
2. Provision a clean target database (preferred for PITR/verification) or restore into the designated recovery target:
   ```bash
   pg_restore \
     --dbname="$TARGET_DATABASE_URL" \
     --clean \
     --if-exists \
     --no-owner \
     --no-acl \
     "prawn_prod_pre_migration_YYYYMMDDTHHMMSSZ.dump"
   ```
3. Verify schema integrity and row counts (`npm run prisma:status` and sanity queries on `tenants`, `users`, `feed_records`).
4. Point `DATABASE_URL` / DNS to the restored instance, start API instances, and confirm `GET /health` returns HTTP `200`.

### Restore Testing
Schedule a monthly or quarterly restore drill into an isolated non-production database to confirm backups are valid and measure actual RTO.

## 4. Rollback Strategy

### Application Rollback vs Database Rollback
Reverting application code (e.g., rolling back a container image or Git commit) **does not revert PostgreSQL schema changes**. If a release included a migration (`prisma migrate deploy`), the database still holds the new schema.

### Preferred Patterns
1. **Expand-Contract (Zero-Downtime Compatible) Migrations:**
   - **Expand:** Add new nullable columns/tables first without dropping or renaming old ones. Deploy API code that writes both or handles both.
   - **Contract:** Remove legacy columns/tables only in a later release after old API instances and old mobile APKs are retired.
2. **Forward-Fix Migrations:**
   - Never delete or manually edit already-applied migration files in `prisma/migrations/`.
   - If a bug is discovered in production, deploy a new forward migration (`prisma migrate dev` -> review -> `prisma migrate deploy`) or roll back only the application code if the schema remains backward-compatible.
3. **Installed Mobile App Compatibility:**
   - Farmers run installed Android APKs that do not update instantaneously when the server deploys. Keep `/api/v1/*` request/response contracts backward-compatible until mobile users have updated.
4. **When Full Database Restore Is Required:**
   - Destructive migrations (`DROP COLUMN` / `DROP TABLE` / bad data backfill) or accidental data corruption require restoring from the pre-migration snapshot or PITR timestamp rather than reversing SQL manually.

## 5. Database Access Security & Responsibilities

- Restrict PostgreSQL firewall/security groups to the API runtime VPC/IP allowlist only (never public `0.0.0.0/0`).
- Use separate least-privilege DB roles for application runtime vs admin/migration tasks where practical.
- DevOps owns infrastructure backups, PITR configuration, and restore drills; Engineering owns backward-compatible Prisma migrations.
