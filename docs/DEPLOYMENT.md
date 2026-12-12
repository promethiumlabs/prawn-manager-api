# API Deployment Guide

## 1. Runtime & Build Artifact

- **Runtime:** Node.js `>= 20.0.0`
- **Install command:** `npm ci`
- **Generate Prisma Client:** `npm run prisma:generate`
- **Build command:** `npm run build` (runs `tsc`)
- **Build output directory:** `dist/`
- **Production entrypoint:** `dist/server.js`
- **Start command:** `npm start` (`node dist/server.js`)

> **Important:** Do **not** run `npm run prisma:migrate` automatically inside every container's startup command if running multiple replicas. Run migrations as a single controlled CI/CD release step before rolling out new API instances.

## 2. Port Binding & Networking

- `src/server.ts` invokes `app.listen(env.PORT)`.
- Because no explicit hostname is passed, Node.js binds to all available interfaces (`0.0.0.0` / `::`), making it compatible with containers, PaaS platforms, and reverse proxies.
- Put HTTPS/TLS termination in front of Node.js (reverse proxy, load balancer, or platform ingress) and expose the public URL over HTTPS (`https://api.yourdomain.com`).

## 3. CORS Configuration

- Controlled by `CORS_ORIGIN` (comma-separated origins, e.g., `https://admin.yourdomain.com`).
- `src/app.ts` enables `credentials: true`.
- `src/config/env.ts` **rejects** startup if `NODE_ENV=production` and `CORS_ORIGIN=*`.
- Native mobile apps (`prawn-manager-mobile`) do not enforce browser CORS, while the web frontend (`prawn-manager-web`) requires its exact origin in `CORS_ORIGIN`.

## 4. Health & Readiness Endpoints

- `GET /health`
- `GET /api/v1/health`

Both execute `SELECT 1` against PostgreSQL:
- **200 OK:** `{ "status": "ok", "database": "connected", "uptime": <seconds>, "timestamp": "...", "environment": "production", "version": "1.0.0" }`
- **503 Service Unavailable:** `{ "status": "degraded", "database": "disconnected", ... }`

Configure platform liveness and readiness probes against `/health`.

## 5. Rate Limiting & Reverse Proxy Note

`src/middlewares/rate-limit.middleware.ts` disables the `x-skip-rate-limit` test header whenever `NODE_ENV=production`. Note that `src/app.ts` does not call `app.set('trust proxy', 1)`; if deploying behind a reverse proxy or load balancer where multiple users share a proxy IP, account for `RATE_LIMIT_MAX` (or add `trust proxy` before scaling high-concurrency NAT traffic).

## 6. Graceful Shutdown

`src/server.ts` handles `SIGTERM` and `SIGINT`:
1. Calls `server.close()` to stop accepting new connections while draining in-flight requests.
2. Calls `prisma.$disconnect()`.
3. Forces process exit with code `1` if shutdown exceeds 10 seconds.

## 6. External Network Dependency (Panchang)

`src/modules/panchang/panchang.service.ts` makes outbound HTTPS GET requests to `https://api.dharun.dev/v1/panchang/{YYYY-MM-DD}` (`lat=13.0827&lng=80.2707&tz=Asia/Kolkata`, 5-second timeout, 24-hour in-memory cache). Ensure outbound HTTPS (`443`) is allowed from the API server/VPC. If `api.dharun.dev` is unreachable, the API degrades safely without failing core farm operations.

## 7. Deployment Sequence

1. Take or verify a fresh PostgreSQL backup.
2. Deploy/checkout the release commit.
3. Run `npm ci` and `npm run prisma:generate`.
4. Run `npm run prisma:migrate` (`prisma migrate deploy`) from a single release job.
5. Run `npm run build`.
6. Inject production environment variables via your secret manager.
7. Start `npm start` (`node dist/server.js`) and wait for `GET /health` to return HTTP `200`.
