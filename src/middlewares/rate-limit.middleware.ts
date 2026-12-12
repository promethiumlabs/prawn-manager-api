import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

/**
 * Rate limiter for sensitive authentication endpoints (login, refresh).
 * Window duration and maximum request counts are configured via validated environment settings.
 * In-memory limitation is suitable for single-node development/testing.
 */
export const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => env.NODE_ENV !== "production" && req.headers["x-skip-rate-limit"] === "true",
  message: {
    error: "Too Many Requests",
    message: "Too many authentication attempts. Please try again later.",
  },
});
