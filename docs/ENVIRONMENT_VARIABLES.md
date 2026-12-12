# API Environment Variables

All core runtime variables are validated at startup by Zod in `src/config/env.ts`. In development, `dotenv.config()` loads `.env` from the repository root; in staging and production, inject these directly via your hosting platform or secret manager.

## Runtime API Variables (`src/config/env.ts`)

| Variable | Purpose | Required | Example Format (Safe Placeholder) | Secret | Build / Runtime | Environments |
|---|---|---|---|---|---|---|
| `PORT` | HTTP listen port | Optional (default `4000`) | `4000` | No | Runtime | Dev, Test, Staging, Prod |
| `NODE_ENV` | Runtime mode (`development` \| `test` \| `production`) | Optional (default `development`) | `production` | No | Runtime | Dev, Test, Staging, Prod |
| `DATABASE_URL` | PostgreSQL 16+ connection string | **Required** | `postgresql://app_user:replace_password@db-host:5432/prawn_prod?sslmode=require` | **Yes** | Runtime + Prisma CLI | Dev, Test, Staging, Prod |
| `CORS_ORIGIN` | Allowed web origins (comma-separated) | Required in Prod (default `*` in dev) | `https://admin.yourdomain.com` | No | Runtime | Dev, Staging, Prod |
| `JWT_SECRET` | HS256 JWT signing key (min 32 chars) | **Required** | `replace-with-64-char-openssl-rand-hex-secret` | **Yes** | Runtime | Dev, Test, Staging, Prod |
| `JWT_EXPIRES_IN` | Access token lifetime (`token.utils.ts`) | Optional (default `15m`) | `15m` | No | Runtime | Dev, Test, Staging, Prod |
| `REFRESH_TOKEN_EXPIRES_DAYS` | Refresh token lifetime in days (`auth.service.ts`) | Optional (default `7`) | `7` | No | Runtime | Dev, Test, Staging, Prod |
| `RATE_LIMIT_WINDOW_MS` | Auth rate-limit window in ms | Optional (default `900000`) | `900000` | No | Runtime | Dev, Test, Staging, Prod |
| `RATE_LIMIT_MAX` | Max auth attempts per IP per window | Optional (default `50`) | `50` | No | Runtime | Dev, Test, Staging, Prod |

## Tooling & Provisioning Variables (Not Used by HTTP Server Runtime)

| Variable | Purpose | Required | Safe Example Placeholder | Secret | Where Used |
|---|---|---|---|---|---|
| `BOOTSTRAP_ADMIN_USERNAME` | Initial `SUPER_ADMIN` login username (min 3 chars) | Required when running `npm run admin:bootstrap` | `platform_admin` | No | `prisma/bootstrap-super-admin.ts` |
| `BOOTSTRAP_ADMIN_PASSWORD` | Initial `SUPER_ADMIN` password (min 12 chars) | Required when running `npm run admin:bootstrap` | `replace-with-strong-passphrase` | **Yes** | `prisma/bootstrap-super-admin.ts` |
| `BOOTSTRAP_ADMIN_NAME` | Display name for initial `SUPER_ADMIN` | Optional (default `"Platform Admin"`) | `Platform Admin` | No | `prisma/bootstrap-super-admin.ts` |
| `BOOTSTRAP_TENANT_NAME` | Platform tenant name | Optional (default `"Platform Administration"`) | `Platform Administration` | No | `prisma/bootstrap-super-admin.ts` |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` / `DB_PORT` | Local Docker PostgreSQL helper settings | Optional | `postgres` / `prawn_farm_dev` / `5432` | Yes (Password) | `docker-compose.yml` only |
| `TEST_DB_USER` / `TEST_DB_PASSWORD` / `TEST_DB_NAME` / `TEST_DB_PORT` | Isolated Docker test DB settings | Optional | `postgres` / `prawn_farm_test` / `5433` | Yes (Password) | `docker-compose.yml` (`test` profile) |

## Production Validation Guards (`src/config/env.ts` & `rate-limit.middleware.ts`)

When `NODE_ENV=production` (recommended for **both** Staging and Production):
1. `CORS_ORIGIN` **cannot** be `*` — the process exits immediately on startup.
2. `JWT_SECRET` **cannot** be shorter than 32 characters and **cannot** contain `"development"` or `"secret-jwt-key"`.
3. Non-production routes under `/api/v1/test` are automatically disabled when `NODE_ENV === "production"`.
4. The `x-skip-rate-limit` test header bypass in `rate-limit.middleware.ts` is disabled when `NODE_ENV === "production"`.

## Generating a Production `JWT_SECRET`

```bash
openssl rand -hex 32
```

Use a unique secret per environment (never reuse Development, Test, or Staging secrets in Production).
