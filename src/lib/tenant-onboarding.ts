import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  adminAuditLogs,
  planChanges,
  roles,
  subscriptions,
  tenantModules,
  tenants,
  usageCounters,
  users,
  type PlanName,
  type ServiceType,
  type TenantStatus,
} from "@/db/schema";
import { hashPassword } from "./password";
import { getCurrentPeriodUtc, TRIAL_DURATION_DAYS } from "./plans";
import { isValidIndonesianWhatsapp, normalizeIndonesianWhatsapp } from "./whatsapp";

export type InitialAccessOption = "trial_14" | "gratis" | "pilot";

export class OnboardingError extends Error {
  status: number;
  code: string;
  existingTenantName?: string;

  constructor(message: string, status: number, code: string, existingTenantName?: string) {
    super(message);
    this.name = "OnboardingError";
    this.status = status;
    this.code = code;
    this.existingTenantName = existingTenantName;
  }
}

export interface OnboardTenantInput {
  businessName: string;
  city: string;
  ownerName: string;
  businessWhatsapp: string;
  password: string;
  address?: string;
  initialAccess?: InitialAccessOption;
  adminActorId?: string | null;
  reason?: string;
}

export const DEFAULT_LAUNDRY_SERVICE_PRESETS: Array<{
  name: string;
  type: ServiceType;
  price: number;
  unit: string;
  minWeightKg: string | null;
  packageContents: string | null;
  standardDurationHours: number;
}> = [
  {
    name: "Cuci Kiloan Reguler",
    type: "kiloan",
    price: 7000,
    unit: "kg",
    minWeightKg: "2.00",
    packageContents: null,
    standardDurationHours: 48,
  },
  {
    name: "Cuci Kiloan Express",
    type: "kiloan",
    price: 12000,
    unit: "kg",
    minWeightKg: "2.00",
    packageContents: null,
    standardDurationHours: 12,
  },
  {
    name: "Setrika Saja",
    type: "kiloan",
    price: 5000,
    unit: "kg",
    minWeightKg: "2.00",
    packageContents: null,
    standardDurationHours: 24,
  },
  {
    name: "Bedcover / Selimut (Satuan)",
    type: "satuan",
    price: 25000,
    unit: "pcs",
    minWeightKg: null,
    packageContents: null,
    standardDurationHours: 48,
  },
  {
    name: "Paket Hemat 5 Kg",
    type: "paket",
    price: 32000,
    unit: "paket",
    minWeightKg: null,
    packageContents: "Cuci, kering, setrika, lipat rapi maksimal 5 kg",
    standardDurationHours: 48,
  },
];

export async function onboardTenant(input: OnboardTenantInput) {
  const db = getDb();
  const businessName = input.businessName.trim();
  const city = input.city.trim();
  const ownerName = input.ownerName.trim();
  const address = (input.address ?? "").trim();
  const rawWhatsapp = input.businessWhatsapp.trim();

  if (!isValidIndonesianWhatsapp(rawWhatsapp)) {
    throw new OnboardingError(
      "Format nomor WhatsApp bisnis tidak valid. Gunakan format Indonesia (contoh: 08123456789 atau +628123456789).",
      400,
      "INVALID_WHATSAPP"
    );
  }

  const normalizedWhatsapp = normalizeIndonesianWhatsapp(rawWhatsapp);

  // Cek duplikasi nomor WhatsApp bisnis unik (lintas format 08... / +62... / 62...)
  const existingTenant = await db
    .select({
      id: tenants.id,
      businessName: tenants.businessName,
      businessWhatsapp: tenants.businessWhatsapp,
    })
    .from(tenants)
    .where(eq(tenants.businessWhatsappNormalized, normalizedWhatsapp))
    .limit(1);

  if (existingTenant[0]) {
    throw new OnboardingError(
      `Nomor WhatsApp bisnis ${normalizedWhatsapp} sudah terdaftar oleh tenant "${existingTenant[0].businessName}". Satu nomor WhatsApp bisnis hanya boleh digunakan untuk satu tenant.`,
      409,
      "DUPLICATE_BUSINESS_WHATSAPP",
      existingTenant[0].businessName
    );
  }

  // Cek juga login_identifier owner agar tidak bertabrakan dengan akun staf lain
  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.loginIdentifier, normalizedWhatsapp))
    .limit(1);

  if (existingUser[0]) {
    throw new OnboardingError(
      `Nomor WhatsApp ${normalizedWhatsapp} sudah digunakan sebagai akun login lain.`,
      409,
      "DUPLICATE_LOGIN_IDENTIFIER"
    );
  }

  const ownerRoleRows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.name, "owner"))
    .limit(1);

  if (!ownerRoleRows[0]) {
    throw new OnboardingError(
      "Referensi peran 'owner' tidak ditemukan. Jalankan migrasi basis data terlebih dahulu.",
      500,
      "MISSING_ROLE_REFERENCE"
    );
  }

  const now = new Date();
  const initialAccess: InitialAccessOption = input.initialAccess ?? "trial_14";

  let plan: PlanName = "tumbuh";
  let status: TenantStatus = "trial";
  let subscriptionStatus = "trial";
  let trialEndsAt: Date | null = new Date(now.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000);
  let pilotFlag = false;
  let subscriptionTier: "trial" | PlanName = "trial";
  let planChangeType: "initial_onboarding" | "pilot_diberi" = "initial_onboarding";

  if (initialAccess === "gratis") {
    plan = "gratis";
    status = "aktif";
    subscriptionStatus = "aktif";
    trialEndsAt = null;
    pilotFlag = false;
    subscriptionTier = "gratis";
  } else if (initialAccess === "pilot") {
    // Sesuai Addendum US-A1 & US-A4: pilot_flag = true, akses setara Tumbuh selama pilot;
    // paket publik tetap gratis sehingga bila akses pilot dicabut kembali ke Gratis tanpa kehilangan data.
    plan = "gratis";
    status = "aktif";
    subscriptionStatus = "pilot";
    trialEndsAt = null;
    pilotFlag = true;
    subscriptionTier = "tumbuh";
    planChangeType = "pilot_diberi";
  }

  const passwordHash = hashPassword(input.password);
  const currentPeriod = getCurrentPeriodUtc(now);

  return await db.transaction(async (tx) => {
    const [createdTenant] = await tx
      .insert(tenants)
      .values({
        businessName,
        ownerName,
        businessWhatsapp: rawWhatsapp,
        businessWhatsappNormalized: normalizedWhatsapp,
        city,
        address,
        subscriptionStatus,
        plan,
        trialEndsAt,
        pilotFlag,
        status,
      })
      .returning();

    const [createdOwner] = await tx
      .insert(users)
      .values({
        tenantId: createdTenant.id,
        name: ownerName,
        loginIdentifier: normalizedWhatsapp,
        whatsapp: normalizedWhatsapp,
        passwordHash,
        roleId: ownerRoleRows[0].id,
        isActive: true,
      })
      .returning();

    // Modul awal selalu Laundry aktif; Kelontong & Bucket berlabel "segera" dan tidak aktif
    await tx.insert(tenantModules).values([
      {
        tenantId: createdTenant.id,
        module: "laundry",
        isActive: true,
        availability: "tersedia",
      },
      {
        tenantId: createdTenant.id,
        module: "kelontong",
        isActive: false,
        availability: "segera",
      },
      {
        tenantId: createdTenant.id,
        module: "bucket",
        isActive: false,
        availability: "segera",
      },
    ]);

    await tx.insert(subscriptions).values({
      tenantId: createdTenant.id,
      tier: subscriptionTier,
      startsAt: now,
      endsAt: trialEndsAt,
      status: "aktif",
    });

    await tx.insert(usageCounters).values({
      tenantId: createdTenant.id,
      period: currentPeriod,
      ordersCreated: 0,
    });

    await tx.insert(planChanges).values({
      tenantId: createdTenant.id,
      fromPlan: null,
      toPlan: initialAccess === "pilot" ? "tumbuh" : plan,
      changeType: planChangeType,
      adminActorId: input.adminActorId ?? null,
      reason:
        input.reason?.trim() ||
        (input.adminActorId
          ? `Onboarding tenant oleh admin (${initialAccess})`
          : "Registrasi mandiri tenant baru (trial 14 hari)"),
    });

    if (input.adminActorId) {
      await tx.insert(adminAuditLogs).values({
        adminActorId: input.adminActorId,
        action: "tenant_onboarded",
        targetTenantId: createdTenant.id,
        reason: input.reason?.trim() || `Onboarding tenant baru (${initialAccess})`,
        metadata: {
          businessName: createdTenant.businessName,
          businessWhatsappNormalized: normalizedWhatsapp,
          initialAccess,
          pilotFlag,
        },
      });
    }

    return {
      tenant: createdTenant,
      owner: {
        id: createdOwner.id,
        tenantId: createdOwner.tenantId,
        name: createdOwner.name,
        loginIdentifier: createdOwner.loginIdentifier,
        role: "owner" as const,
      },
    };
  });
}
