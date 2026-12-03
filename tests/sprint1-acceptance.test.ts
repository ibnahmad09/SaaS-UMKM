import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { resetDatabase } from "@/db/reset";
import { seedDatabase } from "@/db/seed";
import { adminAuditLogs, tenantModules, tenants, usageCounters } from "@/db/schema";
import { ADMIN_SESSION_COOKIE, TENANT_SESSION_COOKIE } from "@/lib/auth";
import { getCurrentPeriodUtc } from "@/lib/plans";

import { POST as registerTenant } from "@/app/api/auth/register/route";
import { POST as tenantLogin } from "@/app/api/auth/login/route";
import { GET as tenantMe } from "@/app/api/auth/me/route";
import { PATCH as patchProfile } from "@/app/api/tenant/profile/route";
import { POST as postServices } from "@/app/api/services/route";
import {
  PATCH as patchServiceById,
  DELETE as deleteServiceById,
} from "@/app/api/services/[id]/route";
import { POST as postCustomers } from "@/app/api/customers/route";
import { POST as postOrders } from "@/app/api/orders/route";
import { GET as getOrderById } from "@/app/api/orders/[id]/route";
import { POST as adminLogin } from "@/app/api/admin/auth/login/route";
import { GET as adminListTenants, POST as adminCreateTenant } from "@/app/api/admin/tenants/route";
import { GET as adminTenantDetail } from "@/app/api/admin/tenants/[id]/route";

function makeRequest(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    tenantToken?: string;
    adminToken?: string;
  }
) {
  const headers = new Headers();
  if (options?.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const cookies: string[] = [];
  if (options?.tenantToken) cookies.push(`${TENANT_SESSION_COOKIE}=${options.tenantToken}`);
  if (options?.adminToken) cookies.push(`${ADMIN_SESSION_COOKIE}=${options.adminToken}`);
  if (cookies.length > 0) headers.set("cookie", cookies.join("; "));
  return new Request(`http://localhost:3000${path}`, {
    method: options?.method ?? "GET",
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe("Kriteria Penerimaan Sprint 1 — US-1, US-5, A4, A5, & Admin v0 (A1-A3 / US-A1)", () => {
  let superadminToken: string;
  let supportToken: string;

  beforeAll(async () => {
    await resetDatabase();
    await seedDatabase();

    const sRes = await adminLogin(
      makeRequest("/api/admin/auth/login", {
        method: "POST",
        body: { email: "superadmin@malldigital.id", password: "Admin123!" },
      })
    );
    superadminToken = (await sRes.json()).sessionToken;

    const supRes = await adminLogin(
      makeRequest("/api/admin/auth/login", {
        method: "POST",
        body: { email: "support@malldigital.id", password: "Support123!" },
      })
    );
    supportToken = (await supRes.json()).sessionToken;
  });

  afterAll(async () => {
    await closeDb();
  });

  it("US-1 & A4: Registrasi tenant baru, penolakan duplikat WhatsApp lintas format (08 vs +62), trial 14 hari, dan onboarding butuh >= 1 layanan aktif", async () => {
    // 1. Registrasi tenant baru memakai format 08...
    const regRes = await registerTenant(
      makeRequest("/api/auth/register", {
        method: "POST",
        body: {
          businessName: "Laundry Maju Lancar",
          city: "Semarang",
          ownerName: "Ibu Wati",
          businessWhatsapp: "0812-5555-6666",
          password: "Password123!",
        },
      })
    );
    expect(regRes.status).toBe(201);
    const regData = await regRes.json();
    const ownerToken = regData.sessionToken;
    const tenantId = regData.tenant.id;

    expect(regData.tenant.status).toBe("trial");
    expect(regData.tenant.plan).toBe("tumbuh");

    // Verifikasi trial_ends_at = hari ini + 14 hari
    const trialEndsAt = new Date(regData.tenant.trialEndsAt);
    const diffDays = Math.round((trialEndsAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    expect(diffDays).toBeGreaterThanOrEqual(13);
    expect(diffDays).toBeLessThanOrEqual(14);

    // Verifikasi modul awal: Laundry aktif, Kelontong & Bucket "segera" tidak aktif
    const mods = await getDb()
      .select()
      .from(tenantModules)
      .where(eq(tenantModules.tenantId, tenantId));
    expect(mods.find((m) => m.module === "laundry")?.isActive).toBe(true);
    expect(mods.find((m) => m.module === "kelontong")?.isActive).toBe(false);
    expect(mods.find((m) => m.module === "kelontong")?.availability).toBe("segera");
    expect(mods.find((m) => m.module === "bucket")?.isActive).toBe(false);
    expect(mods.find((m) => m.module === "bucket")?.availability).toBe("segera");

    // 2. Coba daftar lagi dengan nomor yang SAMA dalam format +62 -> ditolak dengan nama tenant pemiliknya
    const dupRes = await registerTenant(
      makeRequest("/api/auth/register", {
        method: "POST",
        body: {
          businessName: "Laundry Tiruan",
          city: "Semarang",
          ownerName: "Oknum",
          businessWhatsapp: "+62 812 5555 6666",
          password: "Password123!",
        },
      })
    );
    expect(dupRes.status).toBe(409);
    const dupData = await dupRes.json();
    expect(dupData.code).toBe("DUPLICATE_BUSINESS_WHATSAPP");
    expect(dupData.error).toContain("Laundry Maju Lancar");

    // 3. Sebelum punya layanan aktif: canCreateOrder = false dan selesai onboarding ditolak
    const meBefore = await (
      await tenantMe(makeRequest("/api/auth/me", { tenantToken: ownerToken }))
    ).json();
    expect(meBefore.onboarding.activeServiceCount).toBe(0);
    expect(meBefore.onboarding.canCreateOrder).toBe(false);

    const failFinish = await patchProfile(
      makeRequest("/api/tenant/profile", {
        method: "PATCH",
        tenantToken: ownerToken,
        body: { completeOnboarding: true },
      })
    );
    expect(failFinish.status).toBe(400);

    // 4. Owner menambah 1 layanan aktif -> onboarding selesai & siap menerima order
    const addSvcRes = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          name: "Cuci Kiloan Reguler",
          type: "kiloan",
          price: 7000,
          unit: "kg",
          minWeightKg: 2,
          standardDurationHours: 48,
        },
      })
    );
    expect(addSvcRes.status).toBe(201);

    const okFinish = await patchProfile(
      makeRequest("/api/tenant/profile", {
        method: "PATCH",
        tenantToken: ownerToken,
        body: { completeOnboarding: true },
      })
    );
    expect(okFinish.status).toBe(200);

    const meAfter = await (
      await tenantMe(makeRequest("/api/auth/me", { tenantToken: ownerToken }))
    ).json();
    expect(meAfter.onboarding.activeServiceCount).toBe(1);
    expect(meAfter.onboarding.canCreateOrder).toBe(true);
    expect(meAfter.onboarding.isCompleted).toBe(true);
  });

  it("US-5 & A5: Berat minimum kiloan ditegakkan, harga snapshot tidak berubah saat harga naik, dan layanan terpakai hanya bisa dinonaktifkan", async () => {
    const loginRes = await tenantLogin(
      makeRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: "081255556666", password: "Password123!" },
      })
    );
    const ownerToken = (await loginRes.json()).sessionToken;

    // 1. Layanan kiloan tanpa berat minimum ditolak (400)
    const badKiloan = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          name: "Kiloan Tanpa Min",
          type: "kiloan",
          price: 8000,
          unit: "kg",
          standardDurationHours: 24,
        },
      })
    );
    expect(badKiloan.status).toBe(400);

    // 2. Buat layanan kiloan valid (harga lama Rp7.000/kg, min 2 kg) dan layanan belum terpakai
    const svcRes = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          name: "Cuci Komplit Kiloan",
          type: "kiloan",
          price: 7000,
          unit: "kg",
          minWeightKg: 2,
          standardDurationHours: 24,
        },
      })
    );
    expect(svcRes.status).toBe(201);
    const serviceId = (await svcRes.json()).service.id;

    const unusedSvcRes = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          name: "Layanan Sementara",
          type: "satuan",
          price: 10000,
          unit: "pcs",
          standardDurationHours: 24,
        },
      })
    );
    const unusedServiceId = (await unusedSvcRes.json()).service.id;

    // Buat pelanggan untuk order uji
    const custRes = await postCustomers(
      makeRequest("/api/customers", {
        method: "POST",
        tenantToken: ownerToken,
        body: { name: "Pak Anton", whatsapp: "081900001234" },
      })
    );
    const customerId = (await custRes.json()).customer.id;

    // 3. Order kiloan di bawah berat minimum (1 kg < 2 kg) ditolak
    const underMinOrder = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          customerId,
          items: [{ serviceId, quantity: 1 }],
        },
      })
    );
    expect(underMinOrder.status).toBe(400);

    // 4. Order lama dibuat pada harga Rp7.000/kg x 3 kg = Rp21.000
    const oldOrderRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          customerId,
          items: [{ serviceId, quantity: 3 }],
        },
      })
    );
    expect(oldOrderRes.status).toBe(201);
    const oldOrderData = await oldOrderRes.json();
    expect(oldOrderData.order.total).toBe(21000);
    expect(oldOrderData.items[0].unitPriceSnapshot).toBe(7000);

    // 5. Owner menaikkan harga layanan menjadi Rp10.000/kg
    const priceRaiseRes = await patchServiceById(
      makeRequest(`/api/services/${serviceId}`, {
        method: "PATCH",
        tenantToken: ownerToken,
        body: { price: 10000 },
      }),
      { params: Promise.resolve({ id: serviceId }) }
    );
    expect(priceRaiseRes.status).toBe(200);

    // 6. US-5: Order lama TIDAK berubah (tetap Rp21.000 & snapshot Rp7.000)
    const oldOrderCheck = await (
      await getOrderById(
        makeRequest(`/api/orders/${oldOrderData.order.id}`, { tenantToken: ownerToken }),
        { params: Promise.resolve({ id: oldOrderData.order.id }) }
      )
    ).json();
    expect(oldOrderCheck.order.total).toBe(21000);
    expect(oldOrderCheck.items[0].unitPriceSnapshot).toBe(7000);

    // 7. Order baru memakai harga baru Rp10.000/kg x 3 kg = Rp30.000
    const newOrderRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerToken,
        body: {
          customerId,
          items: [{ serviceId, quantity: 3 }],
        },
      })
    );
    expect(newOrderRes.status).toBe(201);
    const newOrderData = await newOrderRes.json();
    expect(newOrderData.order.total).toBe(30000);
    expect(newOrderData.items[0].unitPriceSnapshot).toBe(10000);

    // 8. Layanan yang sudah dipakai order TIDAK boleh dihapus (409), hanya dinonaktifkan
    const delUsed = await deleteServiceById(
      makeRequest(`/api/services/${serviceId}`, {
        method: "DELETE",
        tenantToken: ownerToken,
      }),
      { params: Promise.resolve({ id: serviceId }) }
    );
    expect(delUsed.status).toBe(409);

    const deactivateUsed = await patchServiceById(
      makeRequest(`/api/services/${serviceId}`, {
        method: "PATCH",
        tenantToken: ownerToken,
        body: { isActive: false },
      }),
      { params: Promise.resolve({ id: serviceId }) }
    );
    expect(deactivateUsed.status).toBe(200);

    // Layanan belum terpakai boleh dihapus
    const delUnused = await deleteServiceById(
      makeRequest(`/api/services/${unusedServiceId}`, {
        method: "DELETE",
        tenantToken: ownerToken,
      }),
      { params: Promise.resolve({ id: unusedServiceId }) }
    );
    expect(delUnused.status).toBe(200);
  });

  it("Admin v0 A1–A3 & US-A1: Onboarding dari admin (trial/pilot/gratis), tolak duplikat WA, pencarian/filter, detail kuota 80%/100%, dan audit log", async () => {
    // 1. Support tidak boleh membuat tenant baru (403)
    const supportCreate = await adminCreateTenant(
      makeRequest("/api/admin/tenants", {
        method: "POST",
        adminToken: supportToken,
        body: {
          businessName: "Uji Support",
          city: "Solo",
          ownerName: "Test",
          businessWhatsapp: "081777771111",
          ownerPassword: "Password123!",
          initialAccess: "trial_14",
        },
      })
    );
    expect(supportCreate.status).toBe(403);

    // 2. Superadmin onboarding tenant dengan akses Gratis untuk uji indikator kuota 80% & 100%
    const onboardGratis = await adminCreateTenant(
      makeRequest("/api/admin/tenants", {
        method: "POST",
        adminToken: superadminToken,
        body: {
          businessName: "Laundry Hemat Solo",
          city: "Solo",
          ownerName: "Pak Joko",
          businessWhatsapp: "081777772222",
          ownerPassword: "OwnerSolo123!",
          initialAccess: "gratis",
          reason: "Onboarding uji kuota gratis",
        },
      })
    );
    expect(onboardGratis.status).toBe(201);
    const gratisTenantId = (await onboardGratis.json()).tenant.id;

    // Owner yang baru di-onboard admin bisa langsung login tanpa langkah manual tambahan
    const ownerLoginRes = await tenantLogin(
      makeRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: "+6281777772222", password: "OwnerSolo123!" },
      })
    );
    expect(ownerLoginRes.status).toBe(200);

    // 3. Superadmin onboarding tenant Pilot -> pilot_flag = true & effectivePlan = tumbuh
    const onboardPilot = await adminCreateTenant(
      makeRequest("/api/admin/tenants", {
        method: "POST",
        adminToken: superadminToken,
        body: {
          businessName: "Laundry Pilot Surabaya",
          city: "Surabaya",
          ownerName: "Bu Sari",
          businessWhatsapp: "081777773333",
          ownerPassword: "OwnerPilot123!",
          initialAccess: "pilot",
          reason: "Peserta pilot gelombang 1",
        },
      })
    );
    expect(onboardPilot.status).toBe(201);
    const pilotData = await onboardPilot.json();
    expect(pilotData.tenant.pilotFlag).toBe(true);
    expect(pilotData.tenant.effectivePlan).toBe("tumbuh");

    // 4. Penolakan nomor duplikat lewat Admin A3 dengan format berbeda
    const dupAdmin = await adminCreateTenant(
      makeRequest("/api/admin/tenants", {
        method: "POST",
        adminToken: superadminToken,
        body: {
          businessName: "Duplikat Solo",
          city: "Solo",
          ownerName: "Lain",
          businessWhatsapp: "+62 817-7777-2222",
          ownerPassword: "Password123!",
          initialAccess: "trial_14",
        },
      })
    );
    expect(dupAdmin.status).toBe(409);
    const dupAdminData = await dupAdmin.json();
    expect(dupAdminData.error).toContain("Laundry Hemat Solo");

    // Pastikan jumlah tenant bernama "Duplikat Solo" = 0 (tidak ada baris parsial tercipta)
    const partial = await getDb()
      .select()
      .from(tenants)
      .where(eq(tenants.businessName, "Duplikat Solo"));
    expect(partial.length).toBe(0);

    // 5. A1: Daftar tenant dengan filter status & paket + pencarian (bisa diakses Support)
    const filterPilot = await (
      await adminListTenants(
        makeRequest("/api/admin/tenants?status=pilot&q=Surabaya", { adminToken: supportToken })
      )
    ).json();
    expect(filterPilot.tenants.length).toBe(1);
    expect(filterPilot.tenants[0].businessName).toBe("Laundry Pilot Surabaya");

    const searchByWa = await (
      await adminListTenants(
        makeRequest("/api/admin/tenants?q=081777772222", { adminToken: supportToken })
      )
    ).json();
    expect(searchByWa.tenants.length).toBe(1);
    expect(searchByWa.tenants[0].businessName).toBe("Laundry Hemat Solo");

    // 6. A2: Detail tenant menampilkan indikator 80% (120/150) & 100% (150/150) serta riwayat audit log
    const period = getCurrentPeriodUtc();
    await getDb()
      .update(usageCounters)
      .set({ ordersCreated: 120 })
      .where(and(eq(usageCounters.tenantId, gratisTenantId), eq(usageCounters.period, period)));

    const detail80 = await (
      await adminTenantDetail(
        makeRequest(`/api/admin/tenants/${gratisTenantId}`, { adminToken: supportToken }),
        { params: Promise.resolve({ id: gratisTenantId }) }
      )
    ).json();
    expect(detail80.quotas.orders.indicator).toBe("peringatan_80");
    expect(detail80.quotas.orders.label).toBe("120/150");
    expect(detail80.modules.find((m: { module: string }) => m.module === "laundry").isActive).toBe(
      true
    );
    expect(
      detail80.modules.find((m: { module: string }) => m.module === "kelontong").availability
    ).toBe("segera");
    expect(detail80.auditLogs.some((l: { action: string }) => l.action === "tenant_onboarded")).toBe(
      true
    );

    await getDb()
      .update(usageCounters)
      .set({ ordersCreated: 150 })
      .where(and(eq(usageCounters.tenantId, gratisTenantId), eq(usageCounters.period, period)));

    const detail100 = await (
      await adminTenantDetail(
        makeRequest(`/api/admin/tenants/${gratisTenantId}`, { adminToken: supportToken }),
        { params: Promise.resolve({ id: gratisTenantId }) }
      )
    ).json();
    expect(detail100.quotas.orders.indicator).toBe("kuota_penuh");
    expect(detail100.quotas.orders.label).toBe("150/150");

    // 7. Pastikan aksi onboarding tercatat di tabel admin_audit_logs
    const auditRows = await getDb()
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.targetTenantId, gratisTenantId));
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
    expect(auditRows[0].action).toBe("tenant_onboarded");
    expect(auditRows[0].reason).toContain("Onboarding uji kuota gratis");
  });
});
