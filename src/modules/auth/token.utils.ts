import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import type { JWTAccessPayload } from "./auth.types.js";

/**
 * Signs a short-lived access token containing user identity and token version.
 */
export function signAccessToken(payload: Omit<JWTAccessPayload, "iat" | "exp">): string {
  const options: jwt.SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as NonNullable<jwt.SignOptions["expiresIn"]>,
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

/**
 * Verifies access token signature and expiration. Throws error if invalid or expired.
 */
export function verifyAccessToken(token: string): JWTAccessPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as JWTAccessPayload;
  return decoded;
}

/**
 * Generates a cryptographically secure random refresh token string.
 */
export function generateRefreshToken(): string {
  return crypto.randomBytes(40).toString("hex");
}

/**
 * Hashes a token string using SHA-256 for secure storage in the database.
 * Storing only hashes ensures database compromises do not expose valid tokens.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
