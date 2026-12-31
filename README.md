# Prawn Manager API

Standalone Node.js + Express + TypeScript + Prisma REST API for the Prawn Farm Management System.

> **Synchronization Note:** Shared aquaculture calculations (`calculateDoc`, `doc`, `sumFeed`, `sumTray`) live in [`src/shared/calculations.ts`](./src/shared/calculations.ts). Whenever formulas change, keep `prawn-manager-api`, `prawn-manager-web`, and `prawn-manager-mobile` synchronized.

## Runtime Requirements

- **Node.js:** `>= 20.0.0` (verified with Node v24.18.0)
- **npm:** `>= 10.0.0`
- **Database:** PostgreSQL 16+ (local `docker-compose.yml` uses `postgres:16-alpine`)

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your local `DATABASE_URL` and development `JWT_SECRET`.
3. **Start PostgreSQL (optional Docker helper):**
   ```bash
   docker compose up -d
   ```
4. **Generate Prisma client and apply migrations:**
   ```bash
   npm run prisma:generate
   npm run prisma:migrate:dev
   ```
5. **Start the development server:**
   ```bash
   npm run dev
   ```
   The API starts on `http://localhost:4000` with health check at `http://localhost:4000/health`.

## Scripts Reference

| Command | Script | Description |
|---|---|---|
| Clean install | `npm ci` | Install exact dependencies from `package-lock.json` |
| Development | `npm run dev` | Run API with hot reload via `tsx watch src/server.ts` |
| Type check | `npm run typecheck` | Run TypeScript compiler check (`tsc --noEmit`) |
| Production build | `npm run build` | Compile TypeScript (`src/` -> `dist/`) |
| Production start | `npm start` | Start compiled server (`node dist/server.js`) |
| Test suite | `npm test` | Run Vitest integration/unit tests against `DATABASE_URL` |
| Prisma validate | `npm run prisma:validate` | Validate `prisma/schema.prisma` |
| Prisma generate | `npm run prisma:generate` | Generate Prisma client |
| Prisma status | `npm run prisma:status` | Check applied vs pending migrations |
| Dev migration | `npm run prisma:migrate:dev` | Create/apply migrations locally (`prisma migrate dev`) |
| Prod migration | `npm run prisma:migrate` | Apply committed migrations (`prisma migrate deploy`) |
| Dev seed | `npm run prisma:seed` | Populate deterministic dev/test data (never run in production) |
| Bootstrap admin | `npm run admin:bootstrap` | Provision initial `SUPER_ADMIN` from `BOOTSTRAP_ADMIN_*` env vars |
| Prod admin bootstrap | `npm run admin:bootstrap` | Safely provision `Platform Administration` + initial `SUPER_ADMIN` from env vars |
| Bootstrap admin | `npm run admin:bootstrap` | Provision initial `SUPER_ADMIN` safely via env vars |

## Isolated Integration Test Database Workflow

Database integration tests in `tests/` mutate rows and rely on seeded deterministic accounts. **Never** run `npm test` against Staging, Production, or a live Development DB. Use the isolated test profile instead:

```bash
docker compose --profile test up -d
cp .env.test.example .env.test
# Run migrations, seed, and tests against the isolated port 5433 DB (example PowerShell):
$env:DATABASE_URL="postgresql://postgres:postgres@localhost:5433/prawn_farm_test?schema=public"
$env:NODE_ENV="test"
$env:JWT_SECRET="isolated-test-jwt-secret-key-minimum-32-chars"
npm run prisma:migrate
npm run prisma:seed
npm test
docker compose --profile test down
```

Safe unit/non-DB checks without starting PostgreSQL:
```bash
npx vitest run tests/panchang.test.ts tests/env-config.test.ts
```

## Project Structure

- `src/server.ts` — HTTP server bootstrap, port binding, SIGTERM/SIGINT graceful shutdown
- `src/app.ts` — Express app setup, Helmet, CORS, JSON parsing, health routes, module routers, error handler
- `src/config/env.ts` — Zod validation of environment variables
- `src/database/prisma.ts` — PrismaClient singleton and DB health check
- `src/middlewares/` — JWT authentication, RBAC role guards, auth rate limiter
- `src/modules/` — Domain modules (`auth`, `tenants`, `farmers`, `farms`, `ponds`, `context`, `configurations`, `products`, `inventory`, `feed`, `tray`, `sampling`, `panchang`, `audit`)
- `src/shared/calculations.ts` — Shared pure calculations (`calculateDoc`, `sumFeed`, `sumTray`)
- `prisma/` — `schema.prisma`, `migrations/` (`0001_init`, `0002_add_applications`), development `seed.ts`, and production `bootstrap-super-admin.ts`

## Isolated Test Database Workflow

Integration tests in `tests/` connect to `DATABASE_URL` and create/modify database rows. **Never run `npm test` against Development, Staging, or Production.**

Use the dedicated `postgres-test` container on port `5433` (in-memory `tmpfs`):

```bash
docker compose --profile test up -d postgres-test
cp .env.test.example .env.test
# Set DATABASE_URL=postgresql://postgres:postgres@localhost:5433/prawn_farm_test?schema=public
npx prisma migrate deploy
npm run prisma:seed
npm test
docker compose --profile test down
```

Pure non-database tests (`tests/panchang.test.ts`, `tests/env-config.test.ts`) can run offline without PostgreSQL:

```bash
npx vitest run tests/panchang.test.ts tests/env-config.test.ts
```

## Documentation

- [Expenditure Tracker](./docs/EXPENDITURE.md)

- [Deployment Guide](./docs/DEPLOYMENT.md)
- [Environment Variables](./docs/ENVIRONMENT_VARIABLES.md)
- [Database Migrations](./docs/DATABASE_MIGRATIONS.md)
- [Backup, Restore & Rollback](./docs/BACKUP_RESTORE_ROLLBACK.md)
- [Operations Runbook](./docs/OPERATIONS_RUNBOOK.md)
