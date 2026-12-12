import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

export const envSchema = z
  .object({
    PORT: z.coerce.number().default(4000),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    CORS_ORIGIN: z.string().default("*"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters long"),
    JWT_EXPIRES_IN: z.string().default("15m"),
    REFRESH_TOKEN_EXPIRES_DAYS: z.coerce.number().default(7),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000),
    RATE_LIMIT_MAX: z.coerce.number().default(50),
  })
  .refine(
    (data) => {
      if (data.NODE_ENV === "production") {
        if (
          data.JWT_SECRET.toLowerCase().includes("development") ||
          data.JWT_SECRET.toLowerCase().includes("secret-jwt-key")
        ) {
          return false;
        }
      }
      return true;
    },
    {
      message: "Production environment cannot use default or development JWT_SECRET",
      path: ["JWT_SECRET"],
    }
  )
  .refine(
    (data) => {
      if (data.NODE_ENV === "production" && data.CORS_ORIGIN === "*") {
        return false;
      }
      return true;
    },
    {
      message: "Production environment cannot use wildcard CORS_ORIGIN (*)",
      path: ["CORS_ORIGIN"],
    }
  );

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:", JSON.stringify(parsed.error.format(), null, 2));
  throw new Error("Invalid environment configuration");
}

export const env = parsed.data;
export type Env = z.infer<typeof envSchema>;
