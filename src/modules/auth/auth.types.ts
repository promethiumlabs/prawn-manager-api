import type { Role } from "@prisma/client";

export const PLATFORM_TENANT_ID = "00000000-0000-0000-0000-000000000000";

export interface TokenPayload {
  userId: string;
  tenantId: string;
  role: Role;
  tokenVersion: number;
}

export interface JWTAccessPayload {
  sub: string;
  tenantId: string;
  role: Role;
  isTenantOwner: boolean;
  tokenVersion: number;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  id: string;
  tenantId: string;
  role: Role;
  name: string;
  username: string;
  active: boolean;
  isTenantOwner: boolean;
  tokenVersion: number;
  farmerId?: string | undefined;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    tenantId: string;
    name: string;
    username: string;
    role: Role;
    isTenantOwner: boolean;
    farmerId?: string | undefined;
  };
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
