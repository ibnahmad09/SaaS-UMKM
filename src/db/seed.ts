import "dotenv/config";
import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "./index";
import { runMigrations } from "./migrate";
import {
  customers,
  expenses,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  platformAdmins,
  roles,
  services,
  tenants,
  usageCounters,
  users,
} from "./schema";
import { generateOpaqueToken, hashPassword } from "@/lib/password";
import { getCurrentPeriodUtc } from "@/lib/plans";
import { onboardTenant } from "@/lib/tenant-onboarding";
import { normalizeIndonesianWhatsapp } from "@/lib/whatsapp";

export async function seedDatabase() {
  await runMigrations();
  const db = getDb();

  const roleRows = await db.select().from(roles);
  const roleByName = new Map(roleRows.map((r) => [r.name, r.id]));

  const adminRoleId = roleByName.get("admin_platform");
  const kasirRoleId = roleByName.get("kasir");
  const stafRoleId = roleByName.get("staf_produksi");

  if (!adminRoleId || !kasirRoleId || !stafRoleId) {
    throw new Error("Referensi roles belum lengkap. Jalankan migrasi terlebih dahulu.");
  }

  // 1. Seed Platform Admins (terpisah total dari tenant)
  let [superadmin] = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.email, "superadmin@malldigital.id"))
    .limit(1);

  if (!superadmin) {
    [superadmin] = await db
      .insert(platformAdmins)
      .values({
        name: "Admin Utama Platform",
        email: "superadmin@malldigital.id",
        passwordHash: hashPassword("Admin123!"),
        roleId: adminRoleId,
        platformRole: "superadmin",
        isActive: true,
      })
      .returning();
  }

  let [supportAdmin] = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.email, "support@malldigital.id"))
    .limit(1);

  if (!supportAdmin) {
    [supportAdmin] = await db
      .insert(platformAdmins)
      .values({
        name: "Tim Support Pilot",
        email: "support@malldigital.id",
        passwordHash: hashPassword("Support123!"),
        roleId: adminRoleId,
        platformRole: "support",
        isActive: true,
      })
      .returning();
  }

  // 2. Seed Tenant A — Laundry Berkah Jaya (Trial 14 Hari)
  const tenantAWa = normalizeIndonesianWhatsapp("081211112222");
  let [tenantA] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.businessWhatsappNormalized, tenantAWa))
    .limit(1);

  let ownerAId: string;
  if (!tenantA) {
    const resA = await onboardTenant({
      businessName: "Laundry Berkah Jaya",
      city: "Bandung",
      ownerName: "Ibu Rina",
      businessWhatsapp: "081211112222",
      password: "OwnerA123!",
      address: "Jl. Cihampelas No. 45, Bandung",
      initialAccess: "trial_14",
      adminActorId: superadmin.id,
      reason: "Seed contoh tenant A (trial 14 hari)",
    });
    tenantA = resA.tenant;
    ownerAId = resA.owner.id;

    // Tambah Kasir & Staf Produksi Tenant A
    await db.insert(users).values([
      {
        tenantId: tenantA.id,
        name: "Sari Kasir",
        loginIdentifier: normalizeIndonesianWhatsapp("081211113333"),
        whatsapp: normalizeIndonesianWhatsapp("081211113333"),
        passwordHash: hashPassword("KasirA123!"),
        roleId: kasirRoleId,
        isActive: true,
      },
      {
        tenantId: tenantA.id,
        name: "Budi Produksi",
        loginIdentifier: normalizeIndonesianWhatsapp("081211114444"),
        whatsapp: normalizeIndonesianWhatsapp("081211114444"),
        passwordHash: hashPassword("StafA123!"),
        roleId: stafRoleId,
        isActive: true,
      },
    ]);

    const [svcAKiloan] = await db
      .insert(services)
      .values([
        {
          tenantId: tenantA.id,
          name: "Cuci Kiloan Reguler",
          type: "kiloan",
          price: 7000,
          unit: "kg",
          minWeightKg: "2.00",
          standardDurationHours: 48,
          isActive: true,
        },
        {
          tenantId: tenantA.id,
          name: "Bedcover Besar (Satuan)",
          type: "satuan",
          price: 25000,
          unit: "pcs",
          minWeightKg: null,
          standardDurationHours: 48,
          isActive: true,
        },
        {
          tenantId: tenantA.id,
          name: "Paket Hemat 5 Kg",
          type: "paket",
          price: 32000,
          unit: "paket",
          minWeightKg: null,
          packageContents: "Cuci, kering, setrika, lipat maksimal 5 kg",
          standardDurationHours: 48,
          isActive: true,
        },
      ])
      .returning();

    // Tandai onboarding Tenant A selesai karena sudah punya layanan aktif
    await db
      .update(tenants)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(tenants.id, tenantA.id));

    const [custA] = await db
      .insert(customers)
      .values({
        tenantId: tenantA.id,
        name: "Ibu Dewi",
        whatsapp: "081300001111",
        whatsappNormalized: normalizeIndonesianWhatsapp("081300001111"),
        shortAddress: "Komplek Sukajadi Blok B2",
        notes: "Alergi pewangi terlalu kuat",
      })
      .returning();

    const [orderA] = await db
      .insert(orders)
      .values({
        tenantId: tenantA.id,
        orderNumber: "ORD-DEMO-001",
        customerId: custA.id,
        currentStatus: "diterima",
        estimatedCompletionAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        subtotal: 21000,
        discount: 0,
        extraFee: 0,
        total: 21000,
        remainingBalance: 11000,
        publicTrackingToken: generateOpaqueToken(24),
        clientUuid: crypto.randomUUID(),
        createdBy: ownerAId,
      })
      .returning();

    await db.insert(orderItems).values({
      tenantId: tenantA.id,
      orderId: orderA.id,
      serviceId: svcAKiloan.id,
      serviceNameSnapshot: svcAKiloan.name,
      serviceTypeSnapshot: svcAKiloan.type,
      unitSnapshot: svcAKiloan.unit,
      unitPriceSnapshot: svcAKiloan.price,
      quantity: "3.00",
      subtotal: 21000,
    });

    await db.insert(orderStatusHistory).values({
      tenantId: tenantA.id,
      orderId: orderA.id,
      fromStatus: null,
      toStatus: "diterima",
      changedBy: ownerAId,
      source: "online",
    });

    await db.insert(payments).values({
      tenantId: tenantA.id,
      orderId: orderA.id,
      amount: 10000,
      method: "tunai",
      paymentType: "dp",
      recordedBy: ownerAId,
    });

    await db.insert(expenses).values({
      tenantId: tenantA.id,
      expenseDate: new Date().toISOString().slice(0, 10),
      category: "Deterjen & Pewangi",
      description: "Beli deterjen cair 5L",
      amount: 65000,
      recordedBy: ownerAId,
    });

    await db
      .update(usageCounters)
      .set({ ordersCreated: 1 })
      .where(
        and(
          eq(usageCounters.tenantId, tenantA.id),
          eq(usageCounters.period, getCurrentPeriodUtc())
        )
      );
  }

  // 3. Seed Tenant B — Laundry Kilat Bersih (Peserta Pilot Tumbuh)
  const tenantBWa = normalizeIndonesianWhatsapp("081299998888");
  let [tenantB] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.businessWhatsappNormalized, tenantBWa))
    .limit(1);

  if (!tenantB) {
    const resB = await onboardTenant({
      businessName: "Laundry Kilat Bersih",
      city: "Yogyakarta",
      ownerName: "Bapak Hendra",
      businessWhatsapp: "081299998888",
      password: "OwnerB123!",
      address: "Jl. Kaliurang KM 6, Yogyakarta",
      initialAccess: "pilot",
      adminActorId: superadmin.id,
      reason: "Seed contoh tenant B (peserta pilot)",
    });
    tenantB = resB.tenant;
    const ownerBId = resB.owner.id;

    await db.insert(users).values([
      {
        tenantId: tenantB.id,
        name: "Dini Kasir",
        loginIdentifier: normalizeIndonesianWhatsapp("081299997777"),
        whatsapp: normalizeIndonesianWhatsapp("081299997777"),
        passwordHash: hashPassword("KasirB123!"),
        roleId: kasirRoleId,
        isActive: true,
      },
      {
        tenantId: tenantB.id,
        name: "Agus Produksi",
        loginIdentifier: normalizeIndonesianWhatsapp("081299996666"),
        whatsapp: normalizeIndonesianWhatsapp("081299996666"),
        passwordHash: hashPassword("StafB123!"),
        roleId: stafRoleId,
        isActive: true,
      },
    ]);

    const [svcBKiloan] = await db
      .insert(services)
      .values([
        {
          tenantId: tenantB.id,
          name: "Cuci Kiloan Express",
          type: "kiloan",
          price: 12000,
          unit: "kg",
          minWeightKg: "2.00",
          standardDurationHours: 12,
          isActive: true,
        },
        {
          tenantId: tenantB.id,
          name: "Setrika Saja",
          type: "kiloan",
          price: 5000,
          unit: "kg",
          minWeightKg: "2.00",
          standardDurationHours: 24,
          isActive: true,
        },
      ])
      .returning();

    await db
      .update(tenants)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(tenants.id, tenantB.id));

    // Data mirip dengan Tenant A (nama pelanggan & nomor order sama) untuk menguji isolasi
    const [custB] = await db
      .insert(customers)
      .values({
        tenantId: tenantB.id,
        name: "Ibu Dewi",
        whatsapp: "081300001111",
        whatsappNormalized: normalizeIndonesianWhatsapp("081300001111"),
        shortAddress: "Pogung Baru Blok C1",
        notes: "Pelanggan tetap Tenant B",
      })
      .returning();

    const [orderB] = await db
      .insert(orders)
      .values({
        tenantId: tenantB.id,
        orderNumber: "ORD-DEMO-001",
        customerId: custB.id,
        currentStatus: "dicuci",
        estimatedCompletionAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
        subtotal: 36000,
        discount: 0,
        extraFee: 0,
        total: 36000,
        remainingBalance: 0,
        publicTrackingToken: generateOpaqueToken(24),
        clientUuid: crypto.randomUUID(),
        createdBy: ownerBId,
      })
      .returning();

    await db.insert(orderItems).values({
      tenantId: tenantB.id,
      orderId: orderB.id,
      serviceId: svcBKiloan.id,
      serviceNameSnapshot: svcBKiloan.name,
      serviceTypeSnapshot: svcBKiloan.type,
      unitSnapshot: svcBKiloan.unit,
      unitPriceSnapshot: svcBKiloan.price,
      quantity: "3.00",
      subtotal: 36000,
    });

    await db.insert(orderStatusHistory).values({
      tenantId: tenantB.id,
      orderId: orderB.id,
      fromStatus: "diterima",
      toStatus: "dicuci",
      changedBy: ownerBId,
      source: "online",
    });

    await db.insert(payments).values({
      tenantId: tenantB.id,
      orderId: orderB.id,
      amount: 36000,
      method: "qris_statis",
      paymentType: "penuh",
      recordedBy: ownerBId,
    });

    await db
      .update(usageCounters)
      .set({ ordersCreated: 1 })
      .where(
        and(
          eq(usageCounters.tenantId, tenantB.id),
          eq(usageCounters.period, getCurrentPeriodUtc())
        )
      );
  }

  // 4. Seed Tenant C — Laundry Penuh Kuota (Paket Gratis, 149/150 order bulan ini — siap uji batas 149->150->151)
  const tenantCWa = normalizeIndonesianWhatsapp("081277770001");
  let [tenantC] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.businessWhatsappNormalized, tenantCWa))
    .limit(1);

  if (!tenantC) {
    const resC = await onboardTenant({
      businessName: "Laundry Penuh Kuota",
      city: "Bekasi",
      ownerName: "Pak Dedi",
      businessWhatsapp: "081277770001",
      password: "OwnerC123!",
      address: "Jl. Ahmad Yani No. 8, Bekasi",
      initialAccess: "gratis",
      adminActorId: superadmin.id,
      reason: "Seed tenant C di ambang batas kuota Gratis (149/150) untuk uji audit Sprint 4",
    });
    tenantC = resC.tenant;
    const ownerCId = resC.owner.id;

    const [svcCKiloan] = await db
      .insert(services)
      .values({
        tenantId: tenantC.id,
        name: "Cuci Kiloan Hemat",
        type: "kiloan",
        price: 6000,
        unit: "kg",
        minWeightKg: "2.00",
        standardDurationHours: 24,
        isActive: true,
      })
      .returning();

    await db
      .update(tenants)
      .set({ onboardingCompletedAt: new Date() })
      .where(eq(tenants.id, tenantC.id));

    const [custC] = await db
      .insert(customers)
      .values({
        tenantId: tenantC.id,
        name: "Bu Maya",
        whatsapp: "081377770001",
        whatsappNormalized: normalizeIndonesianWhatsapp("081377770001"),
      })
      .returning();

    const [orderC] = await db
      .insert(orders)
      .values({
        tenantId: tenantC.id,
        orderNumber: "ORD-QUOTA-149",
        customerId: custC.id,
        currentStatus: "dicuci",
        estimatedCompletionAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        subtotal: 18000,
        discount: 0,
        extraFee: 0,
        total: 18000,
        remainingBalance: 18000,
        publicTrackingToken: generateOpaqueToken(24),
        clientUuid: crypto.randomUUID(),
        createdBy: ownerCId,
      })
      .returning();

    await db.insert(orderItems).values({
      tenantId: tenantC.id,
      orderId: orderC.id,
      serviceId: svcCKiloan.id,
      serviceNameSnapshot: svcCKiloan.name,
      serviceTypeSnapshot: svcCKiloan.type,
      unitSnapshot: svcCKiloan.unit,
      unitPriceSnapshot: svcCKiloan.price,
      quantity: "3.00",
      subtotal: 18000,
    });

    await db.insert(orderStatusHistory).values({
      tenantId: tenantC.id,
      orderId: orderC.id,
      fromStatus: "diterima",
      toStatus: "dicuci",
      changedBy: ownerCId,
      source: "online",
    });

    await db
      .update(usageCounters)
      .set({ ordersCreated: 149 })
      .where(
        and(
          eq(usageCounters.tenantId, tenantC.id),
          eq(usageCounters.period, getCurrentPeriodUtc())
        )
      );
  }

  // 5. Seed Tenant D — Laundry Ditangguhkan (Status Suspend — siap uji blokir login & reactivate)
  const tenantDWa = normalizeIndonesianWhatsapp("081277770002");
  let [tenantD] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.businessWhatsappNormalized, tenantDWa))
    .limit(1);

  if (!tenantD) {
    const resD = await onboardTenant({
      businessName: "Laundry Ditangguhkan",
      city: "Depok",
      ownerName: "Pak Tono",
      businessWhatsapp: "081277770002",
      password: "OwnerD123!",
      address: "Jl. Margonda No. 99, Depok",
      initialAccess: "gratis",
      adminActorId: superadmin.id,
      reason: "Seed tenant D tersuspend untuk uji audit Sprint 4",
    });
    tenantD = resD.tenant;

    await db
      .insert(services)
      .values({
        tenantId: tenantD.id,
        name: "Cuci Kiloan Reguler",
        type: "kiloan",
        price: 7000,
        unit: "kg",
        minWeightKg: "2.00",
        standardDurationHours: 48,
        isActive: true,
      });

    [tenantD] = await db
      .update(tenants)
      .set({
        plan: "dasar",
        status: "suspend",
        suspendedReason: "Contoh tenant tersuspend untuk uji audit Sprint 4",
        suspendedAt: new Date(),
        onboardingCompletedAt: new Date(),
      })
      .where(eq(tenants.id, tenantD.id))
      .returning();
  }

  return {
    superadmin,
    supportAdmin,
    tenantA,
    tenantB,
    tenantC,
    tenantD,
  };
}

if (require.main === module) {
  seedDatabase()
    .then((res) => {
      console.log("Seed Sprint 1–4 selesai:");
      console.log("- Superadmin : superadmin@malldigital.id / Admin123!");
      console.log("- Support    : support@malldigital.id / Support123!");
      console.log(`- Tenant A   : ${res.tenantA.businessName} (Owner: 081211112222 / OwnerA123!, Kasir: 081211113333 / KasirA123!, Staf: 081211114444 / StafA123!)`);
      console.log(`- Tenant B   : ${res.tenantB.businessName} (Owner: 081299998888 / OwnerB123!, Kasir: 081299997777 / KasirB123!, Staf: 081299996666 / StafB123!)`);
      console.log(`- Tenant C   : ${res.tenantC.businessName} [Gratis 149/150] (Owner: 081277770001 / OwnerC123!)`);
      console.log(`- Tenant D   : ${res.tenantD.businessName} [Suspend] (Owner: 081277770002 / OwnerD123!)`);
    })
    .catch((err) => {
      console.error("Gagal menjalankan seed:", err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
