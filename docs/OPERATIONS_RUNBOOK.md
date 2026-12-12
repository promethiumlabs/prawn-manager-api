# API Operations Runbook

## Service Overview

- **Process:** `node dist/server.js`
- **Default Port:** `4000` (configured via `PORT`)
- **Health Endpoints:** `GET /health` and `GET /api/v1/health`

## Startup Verification Checklist

1. Confirm `/health` returns HTTP `200` and `"database": "connected"`.
2. Confirm `/api/v1/test/*` returns `404` when `NODE_ENV=production`.
3. Confirm unauthorized requests to `/api/v1/farmers` return `401`.
4. Confirm CORS preflight (`OPTIONS`) succeeds from the Web origin and rejects unknown origins.

## Logging & Diagnostics

- Startup banner logs listening port and `NODE_ENV`.
- Prisma logs `error` in production (`warn` + `error` in development).
- Global Express error handler (`src/app.ts`) catches unhandled errors, logs full stack traces to `stderr` (`console.error`) for HTTP `500` responses, and hides internal details in `production` when generic errors lack a custom message.
- Graceful shutdown logs receipt of `SIGTERM`/`SIGINT` and clean Prisma disconnection.

## Common Incidents & Triage

| Symptom | Likely Cause | Action |
|---|---|---|
| Startup fails with `Invalid environment configuration` | Missing `DATABASE_URL`, short/default `JWT_SECRET`, or `CORS_ORIGIN=*` in production | Verify platform secrets against `docs/ENVIRONMENT_VARIABLES.md` |
| `/health` returns `503` (`database: "disconnected"`) | PostgreSQL unreachable, paused, wrong `DATABASE_URL`, or SSL mismatch | Check DB service status, firewall/VPC rules, and `?sslmode=require` |
| Browser clients get CORS errors | `CORS_ORIGIN` missing exact Web domain (`https://...`) | Add exact scheme+domain to `CORS_ORIGIN` (comma-separated) and restart API |
| Mobile clients fail with `429 Too Many Requests` on login | Exceeded `RATE_LIMIT_MAX` (default `50` per `15m`) from shared NAT IP or missing `trust proxy` | Set `app.set('trust proxy', 1)` if behind Nginx/ALB/Cloudflare, or adjust `RATE_LIMIT_MAX`. Note: `x-skip-rate-limit` is ignored when `NODE_ENV=production`. |
| Tithi badge missing on mobile | `api.dharun.dev` timeout (>5s) or rate-limit | Non-fatal; check outbound HTTPS (`443`) from API server; core app remains operational |

## Maintenance Procedures

- **Rotating `JWT_SECRET`:** Updating `JWT_SECRET` invalidates all active access tokens (users refresh cleanly or re-login). Plan during low-traffic hours if possible.
- **Database Connection Pool:** Managed by Prisma (`DATABASE_URL` supports `?connection_limit=N`). Tune per instance count vs PostgreSQL `max_connections`.
