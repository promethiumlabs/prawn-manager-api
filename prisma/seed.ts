import { PrismaClient, Role, ConfigType, AuditAction, MovementKind } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

// Deterministic UUIDs for development
export const PLATFORM_TENANT_ID = "00000000-0000-0000-0000-000000000000";
export const PLATFORM_ADMIN_USER_ID = "00000000-0000-0000-0000-000000000001";

export const TENANT_1_ID = "11111111-1111-1111-1111-111111111111";
export const TENANT_1_OWNER_ID = "11111111-1111-1111-1111-111111111100";

// Helper for deterministic UUID generation for seed entities (8-4-4-4-12)
function makeUuid(prefix: string, indexA: number, indexB = 0, indexC = 0): string {
  const pad4 = (n: number) => n.toString(16).padStart(4, "0");
  return `${prefix}-0000-0000-${pad4(indexA)}-${pad4(indexB)}${pad4(indexC)}0000`;
}

export async function main() {
  console.log("🌱 Starting deterministic database seed...");

  const adminHash = await argon2.hash("admin123");
  const masterHash = await argon2.hash("master123");
  const farmerHash = await argon2.hash("farmer123");

  // 1. Platform Tenant & Super Admin
  const platformTenant = await prisma.tenant.upsert({
    where: { id: PLATFORM_TENANT_ID },
    update: { name: "Platform Administration", active: true },
    create: {
      id: PLATFORM_TENANT_ID,
      name: "Platform Administration",
      active: true,
    },
  });

  await prisma.user.upsert({
    where: { id: PLATFORM_ADMIN_USER_ID },
    update: {
      tenantId: platformTenant.id,
      role: Role.SUPER_ADMIN,
      name: "Platform Admin",
      username: "admin",
      passwordHash: adminHash,
      active: true,
      isTenantOwner: false,
    },
    create: {
      id: PLATFORM_ADMIN_USER_ID,
      tenantId: platformTenant.id,
      role: Role.SUPER_ADMIN,
      name: "Platform Admin",
      username: "admin",
      passwordHash: adminHash,
      active: true,
      isTenantOwner: false,
    },
  });

  // 2. Tenant 1 & Owner Master
  const tenant1 = await prisma.tenant.upsert({
    where: { id: TENANT_1_ID },
    update: { name: "Bluewater Aquaculture", active: true },
    create: {
      id: TENANT_1_ID,
      name: "Bluewater Aquaculture",
      active: true,
    },
  });

  await prisma.user.upsert({
    where: { id: TENANT_1_OWNER_ID },
    update: {
      tenantId: tenant1.id,
      role: Role.MASTER,
      name: "Jeffrin Rijo",
      username: "master",
      passwordHash: masterHash,
      active: true,
      isTenantOwner: true,
    },
    create: {
      id: TENANT_1_OWNER_ID,
      tenantId: tenant1.id,
      role: Role.MASTER,
      name: "Jeffrin Rijo",
      username: "master",
      passwordHash: masterHash,
      active: true,
      isTenantOwner: true,
    },
  });

  // 3. Single Feed Product
  const productsData = [
    {
      id: "22222222-2222-2222-2222-222222220001",
      code: "FEED-01",
      name: "Feed",
      unit: "kg",
      stock: 0.0,
      lowStock: 100.0,
      active: true,
    },
  ];

  for (const prod of productsData) {
    await prisma.product.upsert({
      where: { id: prod.id },
      update: { ...prod, tenantId: tenant1.id },
      create: { ...prod, tenantId: tenant1.id },
    });
  }

  // 4. Configurations (Feed Codes & Feeding Timings)
  const feedCodesData = [
    { id: "33333333-3333-3333-3333-333333330001", name: "PF-01 · Grower" },
    { id: "33333333-3333-3333-3333-333333330002", name: "PF-02 · Starter" },
  ];

  for (const fc of feedCodesData) {
    await prisma.configuration.upsert({
      where: { id: fc.id },
      update: { tenantId: tenant1.id, type: ConfigType.FEED_CODE, name: fc.name, active: true },
      create: { id: fc.id, tenantId: tenant1.id, type: ConfigType.FEED_CODE, name: fc.name, active: true },
    });
  }

  const timingsData = [
    { id: "33333333-3333-3333-3333-333333330011", name: "Morning", time: "06:00" },
    { id: "33333333-3333-3333-3333-333333330012", name: "Midday", time: "11:00" },
    { id: "33333333-3333-3333-3333-333333330013", name: "Afternoon", time: "16:00" },
    { id: "33333333-3333-3333-3333-333333330014", name: "Evening", time: "21:00" },
  ];

  for (const t of timingsData) {
    await prisma.configuration.upsert({
      where: { id: t.id },
      update: { tenantId: tenant1.id, type: ConfigType.FEEDING_TIMING, name: t.name, time: t.time, active: true },
      create: { id: t.id, tenantId: tenant1.id, type: ConfigType.FEEDING_TIMING, name: t.name, time: t.time, active: true },
    });
  }

  // 5. Farmers, Farms, Ponds & Selections
  const farmersData = [
    { name: "Ravi Kumar", username: "ravi", active: true, location: "Nellore, Andhra Pradesh", farmsCount: 2 },
    { name: "Suresh Reddy", username: "suresh", active: true, location: "Bhimavaram, Andhra Pradesh", farmsCount: 1 },
    { name: "Lakshmi Narayanan", username: "lakshmi", active: true, location: "Nagapattinam, Tamil Nadu", farmsCount: 1 },
    { name: "Venkatesh Rao", username: "venkatesh", active: true, location: "Ongole, Andhra Pradesh", farmsCount: 1 },
    { name: "Arun Prakash", username: "arun", active: false, location: "Cuddalore, Tamil Nadu", farmsCount: 1 },
    { name: "Priya Devi", username: "priya", active: true, location: "Kakinada, Andhra Pradesh", farmsCount: 1 },
  ];

  const farmNames = [
    ["Bluewater Farm", "Coastal Prawn Farm"],
    ["Sunrise Aqua Farm"],
    ["Green Coast Farm"],
    ["Ocean Harvest"],
    ["Delta Aqua Farm"],
    ["Seabreeze Farm"],
  ];

  const seededPonds: Array<{ id: string; farmId: string; farmerId: string; tenantId: string }> = [];

  for (let i = 0; i < farmersData.length; i++) {
    const f = farmersData[i]!;
    const userId = makeUuid("44444444", i);
    const farmerId = makeUuid("55555555", i);

    // Create / Update User
    await prisma.user.upsert({
      where: { id: userId },
      update: {
        tenantId: tenant1.id,
        role: Role.FARM_USER,
        name: f.name,
        username: f.username,
        passwordHash: farmerHash,
        active: f.active,
        isTenantOwner: false,
      },
      create: {
        id: userId,
        tenantId: tenant1.id,
        role: Role.FARM_USER,
        name: f.name,
        username: f.username,
        passwordHash: farmerHash,
        active: f.active,
        isTenantOwner: false,
      },
    });

    // Create / Update Farmer
    await prisma.farmer.upsert({
      where: { id: farmerId },
      update: { userId, tenantId: tenant1.id },
      create: { id: farmerId, userId, tenantId: tenant1.id },
    });

    let firstFarmId: string | null = null;
    let firstPondId: string | null = null;

    // Create Farms
    for (let farmIdx = 0; farmIdx < f.farmsCount; farmIdx++) {
      const farmId = makeUuid("66666666", i, farmIdx);
      if (!firstFarmId) firstFarmId = farmId;
      const farmName = farmNames[i]?.[farmIdx] ?? `${f.name} Farm ${farmIdx + 1}`;

      await prisma.farm.upsert({
        where: { id: farmId },
        update: {
          tenantId: tenant1.id,
          farmerId,
          name: farmName,
          location: f.location,
          owner: f.name,
        },
        create: {
          id: farmId,
          tenantId: tenant1.id,
          farmerId,
          name: farmName,
          location: f.location,
          owner: f.name,
        },
      });

      // Ponds: Farmer 0 Farm 0 has 3 ponds, others have 2 ponds
      const pondCount = i === 0 && farmIdx === 0 ? 3 : 2;
      for (let pIdx = 0; pIdx < pondCount; pIdx++) {
        const pondId = makeUuid("77777777", i, farmIdx, pIdx);
        if (!firstPondId) firstPondId = pondId;

        const pondNumber = `Pond ${String(pIdx + 1).padStart(2, "0")}`;

        await prisma.pond.upsert({
          where: { id: pondId },
          update: {
            tenantId: tenant1.id,
            farmId,
            farmerId,
            number: pondNumber,
            wsa: 1.0,
            stocking: 100000,
            density: 10.0,
            stockingDate: new Date("2026-09-01"),
            waterSource: "Sea",
            waterOther: "",
            salinity: "16–30 ppt",
            soil: "Clay",
            soilOther: "",
          },
          create: {
            id: pondId,
            tenantId: tenant1.id,
            farmId,
            farmerId,
            number: pondNumber,
            wsa: 1.0,
            stocking: 100000,
            density: 10.0,
            stockingDate: new Date("2026-09-01"),
            waterSource: "Sea",
            waterOther: "",
            salinity: "16–30 ppt",
            soil: "Clay",
            soilOther: "",
          },
        });

        seededPonds.push({ id: pondId, farmId, farmerId, tenantId: tenant1.id });
      }
    }

    // Farmer Selection
    if (firstFarmId && firstPondId) {
      await prisma.farmerSelection.upsert({
        where: { farmerId },
        update: {
          farmId: firstFarmId,
          pondId: firstPondId,
          lastDate: new Date(),
        },
        create: {
          farmerId,
          farmId: firstFarmId,
          pondId: firstPondId,
          lastDate: new Date(),
        },
      });
    }
  }

  // 6. Operational Records (Feed, Tray, Sampling for today)
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Seed sample feed records for the first 3 ponds
  for (let i = 0; i < Math.min(3, seededPonds.length); i++) {
    const pond = seededPonds[i]!;
    const feedId = makeUuid("88888888", i);
    const trayId = makeUuid("99999999", i);
    const samplingId = makeUuid("aaaaaaaa", i);

    await prisma.feedRecord.upsert({
      where: { feed_pond_date_unique: { pondId: pond.id, date: today } },
      update: {
        quantities: { t1: 18 + i * 2, t2: 20 + i * 2, t3: 22 + i * 2, t4: 20 + i * 2 },
        feedCodeId: feedCodesData[0]!.id,
        editor: "System Seed",
      },
      create: {
        id: feedId,
        tenantId: pond.tenantId,
        farmerId: pond.farmerId,
        pondId: pond.id,
        date: today,
        quantities: { t1: 18 + i * 2, t2: 20 + i * 2, t3: 22 + i * 2, t4: 20 + i * 2 },
        feedCodeId: feedCodesData[0]!.id,
        editor: "System Seed",
      },
    });

    await prisma.trayRecord.upsert({
      where: { tray_pond_date_unique: { pondId: pond.id, date: today } },
      update: {
        quantities: { t1: 0, t2: 0.2, t3: 0.1, t4: 0 },
        editor: "System Seed",
      },
      create: {
        id: trayId,
        tenantId: pond.tenantId,
        farmerId: pond.farmerId,
        pondId: pond.id,
        date: today,
        quantities: { t1: 0, t2: 0.2, t3: 0.1, t4: 0 },
        editor: "System Seed",
      },
    });

    await prisma.samplingRecord.upsert({
      where: { id: samplingId },
      update: {
        tenantId: pond.tenantId,
        farmerId: pond.farmerId,
        pondId: pond.id,
        date: today,
        previous: 14.0,
        present: 17.0 + i,
        weightGain: 3.0 + i,
        adg: 0.42,
        sr: 85.0,
        biomass: 1445.0,
        totalFeed: 1500.0,
        fcr: 1.04,
        editor: "System Seed",
      },
      create: {
        id: samplingId,
        tenantId: pond.tenantId,
        farmerId: pond.farmerId,
        pondId: pond.id,
        date: today,
        previous: 14.0,
        present: 17.0 + i,
        weightGain: 3.0 + i,
        adg: 0.42,
        sr: 85.0,
        biomass: 1445.0,
        totalFeed: 1500.0,
        fcr: 1.04,
        editor: "System Seed",
      },
    });
  }

  console.log("✅ Seed completed successfully!");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
