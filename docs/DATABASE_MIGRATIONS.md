# Database & Prisma Migration Strategy

## Prisma Configuration

- **Prisma CLI / Client version:** `^5.22.0`
- **Schema path:** `prisma/schema.prisma`
- **Migrations directory:** `prisma/migrations/`
  1. `0001_init/migration.sql` — Initial schema, enums, composite ownership FKs, partial unique indexes, and CHECK constraints.
  2. `0002_add_applications/migration.sql` — Adds `'APPLICATION'` to `ConfigType` enum and `applications JSONB NOT NULL DEFAULT '[]'` column to `feed_records`.
- **Database engine:** PostgreSQL 16+

## Isolated Database Environments

Provision separate PostgreSQL databases and credentials per environment:

| Environment | Database Purpose | `DATABASE_URL` Isolation |
|---|---|---|
| **Development** | Local developer experimentation and migration creation | Local PostgreSQL or Docker (`prawn_farm_dev`, port `5432`) |
| **Testing** | Automated Vitest/Supertest runs (`npm test`) | Dedicated ephemeral test DB (`prawn_farm_test`, port `5433`) — integration tests mutate/clean rows |
| **Staging** | Pre-production verification with production-like config | Separate managed DB instance/database with TLS and dedicated credentials |
| **Production** | Live customer data | Managed PostgreSQL with automated backups, PITR, SSL (`?sslmode=require`), restricted VPC |

> Never run `npm test` or `npm run prisma:seed` against Development (if holding staging data), Staging, or Production databases.

## Isolated Test Database Workflow

Database integration tests in `tests/` authenticate against seeded accounts and create/delete test rows. Always run them against an **isolated test database**:

1. Start the ephemeral test container from `docker-compose.yml` (`tmpfs`, port `5433`):
   ```bash
   docker compose --profile test up -d postgres-test
   ```
2. Export isolated test environment variables (see `.env.test.example`):
   ```powershell
   # Windows PowerShell
   $env:NODE_ENV="test"
   $env:DATABASE_URL="postgresql://postgres:postgres@localhost:5433/prawn_farm_test?schema=public"
   $env:JWT_SECRET="isolated-test-jwt-secret-key-minimum-32-chars"
   ```
3. Apply migrations, seed test fixtures, and run the full test suite:
   ```bash
   npm run prisma:migrate
   npm run prisma:seed
   npm test
   ```
4. Tear down the ephemeral test container when done:
   ```bash
   docker compose --profile test down
   ```

## Migration Workflow by Stage

### 1. Development (Creating Migrations)
1. Edit `prisma/schema.prisma`.
2. Generate and apply migration locally:
   ```bash
   npm run prisma:migrate:dev -- --name describe_change
   ```
3. Inspect the generated SQL inside `prisma/migrations/<timestamp>_describe_change/migration.sql` for locking or destructive statements (`DROP COLUMN`, `DROP TABLE`, table rewrites).
4. Regenerate client and run tests against the isolated test DB:
   ```bash
   npm run prisma:generate
   ```
5. Commit `prisma/schema.prisma` and the new `prisma/migrations/` folder together.

### 2. Staging (Pre-Release Verification)
1. Deploy the release artifact or checkout the tag.
2. Check migration status:
   ```bash
   npm run prisma:status
   ```
3. Apply committed migrations using `migrate deploy` (never `migrate dev` or `db push`):
   ```bash
   npm run prisma:migrate
   ```
4. Verify `/health` returns `200` and execute smoke tests against Staging.

### 3. Production (Controlled Release)
1. **Verify backup:** Ensure an automated snapshot or manual `pg_dump` completed immediately prior to migration.
2. **Run as a single controlled job:** Execute `npm run prisma:migrate` (`npx prisma migrate deploy`) once from CI/CD or a one-off release task — **never** embed `prisma migrate deploy` inside multi-replica container startup scripts.
3. **Verify status:** Run `npm run prisma:status` to confirm zero pending/failed migrations.
4. **Start/roll out API instances** and verify `GET /health` returns HTTP `200` (`database: "connected"`).

## PostgreSQL TLS & Least-Privilege Permissions

- **TLS Enforcement:** Require `?sslmode=require` (or `verify-full` with provider CA bundle) in Staging and Production `DATABASE_URL`. Configure managed PostgreSQL to reject non-TLS connections (`rds.force_ssl=1` / `ssl=on`).
- **Role Separation (Recommended):**
  - **Migration / Admin Role** (used only by CI `prisma migrate deploy`): owns schema/tables so it can execute DDL (`CREATE`, `ALTER`).
  - **Runtime Application Role** (used by `node dist/server.js`): granted `USAGE` on schema `public` and `SELECT, INSERT, UPDATE, DELETE` on tables/sequences only — no `SUPERUSER`, no `CREATEDB`, no `DROP TABLE` privileges.

## Initial Production `SUPER_ADMIN` Provisioning

`prisma/seed.ts` creates demo tenants and hardcoded development passwords (`admin123`, `master123`, `farmer123`) and **must never run in Production**.

Instead, use the dedicated provisioning script after migrations complete:

```bash
export DATABASE_URL="postgresql://migration_user:replace_pw@prod-db:5432/prawn_prod?sslmode=require"
export BOOTSTRAP_ADMIN_USERNAME="platform_admin"
export BOOTSTRAP_ADMIN_PASSWORD="<STRONG_12_PLUS_CHAR_PASSPHRASE>"
export BOOTSTRAP_ADMIN_NAME="Platform Admin"

npm run admin:bootstrap
```

The script (`prisma/bootstrap-super-admin.ts`) validates username/password length, hashes with Argon2, creates the `Platform Administration` tenant (`00000000-0000-0000-0000-000000000000`), and upserts the `SUPER_ADMIN` account cleanly without seeding demo farms.

## Forbidden Production Commands

- **NEVER** run `npx prisma db push` in Staging or Production (bypasses migration history and risks silent data loss).
- **NEVER** run `npx prisma migrate reset` in Staging or Production (drops and wipes the database).
- **NEVER** run `npm run prisma:seed` in Production.
