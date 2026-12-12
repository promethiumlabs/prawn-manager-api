import "dotenv/config";
import { PrismaClient, Role } from "@prisma/client";
import argon2 from "argon2";

const PLATFORM_TENANT_ID = "00000000-0000-0000-0000-000000000000";

async function main() {
  const username = process.env["BOOTSTRAP_ADMIN_USERNAME"]?.trim();
  const password = process.env["BOOTSTRAP_ADMIN_PASSWORD"];
  const name = process.env["BOOTSTRAP_ADMIN_NAME"]?.trim() || "Platform Admin";
  const tenantName = process.env["BOOTSTRAP_TENANT_NAME"]?.trim() || "Platform Administration";

  if (!username || username.length < 3) {
    throw new Error("BOOTSTRAP_ADMIN_USERNAME is required (minimum 3 characters).");
  }
  if (!password || password.length < 12) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD is required (minimum 12 characters).");
  }
  if (!process.env["DATABASE_URL"]) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await argon2.hash(password);

    const tenant = await prisma.tenant.upsert({
      where: { id: PLATFORM_TENANT_ID },
      update: { name: tenantName, active: true },
      create: {
        id: PLATFORM_TENANT_ID,
        name: tenantName,
        active: true,
      },
    });

    const user = await prisma.user.upsert({
      where: { username },
      update: {
        tenantId: tenant.id,
        role: Role.SUPER_ADMIN,
        name,
        passwordHash,
        active: true,
        isTenantOwner: false,
        deletedAt: null,
      },
      create: {
        tenantId: tenant.id,
        role: Role.SUPER_ADMIN,
        name,
        username,
        passwordHash,
        active: true,
        isTenantOwner: false,
      },
    });

    console.log(
      `Provisioned SUPER_ADMIN '${user.username}' (id=${user.id}) in tenant '${tenant.name}' (${tenant.id}).`
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("SUPER_ADMIN bootstrap failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

