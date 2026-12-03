import crypto from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { resetDatabase } from "@/db/reset";
import { seedDatabase } from "@/db/seed";
import {
  adminAuditLogs,
  customers,
  orderStatusHistory,
  orders,
  payments,
  planChanges,
  services,
  tenantModules,
  tenants,
} from "@/db/schema";
import { ADMIN_SESSION_COOKIE, TENANT_SESSION_COOKIE } from "@/lib/auth";

import { POST as tenantLogin } from "@/app/api/auth/login/route";
import { GET as tenantMe } from "@/app/api/auth/me/route";
import { POST as adminLogin } from "@/app/api/admin/auth/login/route";
import { POST as postOfflineSync } from "@/app/api/sync/offline/route";
import { GET as getOrders, POST as postOrders } from "@/app/api/orders/route";
import { GET as getOrderById, PATCH as patchOrderById } from "@/app/api/orders/[id]/route";
import { PATCH as patchOrderStatus } from "@/app/api/orders/[id]/status/route";
import {
  GET as getOrderPayments,
  POST as postOrderPayments,
} from "@/app/api/orders/[id]/payments/route";
import { POST as postWhatsappClick } from "@/app/api/orders/[id]/whatsapp-click/route";
import { GET as getPayments, POST as postPayments } from "@/app/api/payments/route";
import { GET as getCustomers, POST as postCustomers } from "@/app/api/customers/route";
import { PATCH as patchCustomerById } from "@/app/api/customers/[id]/route";
import { GET as getServices, POST as postServices } from "@/app/api/services/route";
import { PATCH as patchServiceById } from "@/app/api/services/[id]/route";
import { POST as postTenantUsers } from "@/app/api/tenant/users/route";
import { GET as getDailyReport } from "@/app/api/reports/daily/route";
import { GET as exportCsvReport } from "@/app/api/reports/export/route";
import { GET as getBilling } from "@/app/api/billing/route";
import { POST as postInvoice } from "@/app/api/billing/invoices/route";
import {
  GET as getInvoiceById,
  PATCH as patchInvoiceProof,
} from "@/app/api/billing/invoices/[id]/route";
import { GET as publicTrackOrder } from "@/app/api/public/track/[token]/route";
import { POST as adminConfirmInvoice } from "@/app/api/admin/invoices/[id]/confirm/route";
import { POST as adminTenantPlan } from "@/app/api/admin/tenants/[id]/plan/route";
import { PATCH as adminTenantModules } from "@/app/api/admin/tenants/[id]/modules/route";
import { POST as adminTenantStatus } from "@/app/api/admin/tenants/[id]/status/route";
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

async function loginTenant(identifier: string, password: string): Promise<string> {
  const res = await tenantLogin(
    makeRequest("/api/auth/login", { method: "POST", body: { identifier, password } })
  );
  expect(res.status).toBe(200);
  return (await res.json()).sessionToken;
}

async function loginAdmin(email: string, password: string): Promise<string> {
  const res = await adminLogin(
    makeRequest("/api/admin/auth/login", { method: "POST", body: { email, password } })
  );
  expect(res.status).toBe(200);
  return (await res.json()).sessionToken;
}

describe("Suite Uji Sprint 4 — Offline Idempotency/Konflik, Enforcement Freemium Opsi A, Billing Manual, & Admin v0 A4–A6", () => {
  let tenantAId: string;
  let tenantBId: string;
  let tenantCId: string;
  let tenantDId: string;

  let ownerAToken: string;
  let kasirAToken: string;
  let stafAToken: string;
  let ownerCToken: string;
  let superadminToken: string;
  let supportToken: string;

  let svcAKiloanId: string;
  let customerAId: string;
  let svcCKiloanId: string;
  let customerCId: string;
  let runningOrderCId: string;

  beforeAll(async () => {
    await resetDatabase();
    const seeded = await seedDatabase();
    tenantAId = seeded.tenantA.id;
    tenantBId = seeded.tenantB.id;
    tenantCId = seeded.tenantC.id;
    tenantDId = seeded.tenantD.id;

    ownerAToken = await loginTenant("081211112222", "OwnerA123!");
    kasirAToken = await loginTenant("081211113333", "KasirA123!");
    stafAToken = await loginTenant("081211114444", "StafA123!");
    ownerCToken = await loginTenant("081277770001", "OwnerC123!");
    superadminToken = await loginAdmin("superadmin@malldigital.id", "Admin123!");
    supportToken = await loginAdmin("support@malldigital.id", "Support123!");

    const db = getDb();
    const [svcA] = await db.select().from(services).where(eq(services.tenantId, tenantAId)).limit(1);
    const [custA] = await db.select().from(customers).where(eq(customers.tenantId, tenantAId)).limit(1);
    const [svcC] = await db.select().from(services).where(eq(services.tenantId, tenantCId)).limit(1);
    const [custC] = await db.select().from(customers).where(eq(customers.tenantId, tenantCId)).limit(1);
    const [ordC] = await db.select().from(orders).where(eq(orders.tenantId, tenantCId)).limit(1);

    svcAKiloanId = svcA.id;
    customerAId = custA.id;
    svcCKiloanId = svcC.id;
    customerCId = custC.id;
    runningOrderCId = ordC.id;
  });

  afterAll(async () => {
    await closeDb();
  });

  it("US-11: Sinkronisasi ulang antrean offline tidak menggandakan order/pembayaran, menangani konflik status & pembayaran, serta menolak tenant_id di payload", async () => {
    const orderClientUuid = crypto.randomUUID();
    const upfrontPayUuid = crypto.randomUUID();
    const payClientUuid = crypto.randomUUID();

    // 0. Menyisipkan tenant_id di dalam payload operasi ditolak (400)
    const injectedRes = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                tenantId: tenantBId,
                clientUuid: crypto.randomUUID(),
                customerId: customerAId,
                items: [{ serviceId: svcAKiloanId, quantity: 3 }],
              },
            },
          ],
        },
      })
    );
    expect(injectedRes.status).toBe(400);

    // 1. Kirim antrean offline buat order (Rp21.000) + DP Rp10.000 DUA KALI -> tetap 1 order & 1 pembayaran!
    const createBatch = {
      operations: [
        {
          type: "create_order",
          payload: {
            clientUuid: orderClientUuid,
            customerId: customerAId,
            items: [{ serviceId: svcAKiloanId, quantity: 3 }],
            paymentMode: "dp",
            initialPaymentAmount: 10000,
            initialPaymentMethod: "tunai",
            initialPaymentClientUuid: upfrontPayUuid,
          },
        },
      ],
    };

    const firstSync = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: kasirAToken,
          body: createBatch,
        })
      )
    ).json();
    expect(firstSync.results[0].status).toBe("created");
    const createdOrderId = firstSync.results[0].orderId as string;

    const secondSync = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: kasirAToken,
          body: createBatch,
        })
      )
    ).json();
    expect(secondSync.results[0].status).toBe("idempotent_replay");
    expect(secondSync.results[0].orderId).toBe(createdOrderId);

    // 2. Kirim pembayaran pelunasan Rp11.000 DUA KALI dengan payClientUuid sama -> tetap 1 pembayaran pelunasan!
    const payBatch = {
      operations: [
        {
          type: "record_payment",
          payload: {
            clientUuid: payClientUuid,
            orderId: createdOrderId,
            amount: 11000,
            method: "qris_statis",
            paymentType: "pelunasan",
          },
        },
      ],
    };

    const paySync1 = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: kasirAToken,
          body: payBatch,
        })
      )
    ).json();
    expect(paySync1.results[0].status).toBe("created");

    const paySync2 = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: kasirAToken,
          body: payBatch,
        })
      )
    ).json();
    expect(paySync2.results[0].status).toBe("idempotent_replay");

    const db = getDb();
    const orderPayments = await db
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, tenantAId), eq(payments.orderId, createdOrderId)));
    expect(orderPayments).toHaveLength(2); // 1 DP + 1 pelunasan, TIDAK ganda!

    // 3. Konflik pembayaran offline: perangkat lain offline mengirim pembayaran lagi Rp5.000 saat order sudah lunas
    //    -> tidak menimpa pembayaran lama; masuk catatan terpisah (conflictFlag = true) untuk verifikasi owner!
    const conflictPaySync = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: kasirAToken,
          body: {
            operations: [
              {
                type: "record_payment",
                payload: {
                  clientUuid: crypto.randomUUID(),
                  orderId: createdOrderId,
                  amount: 5000,
                  method: "tunai",
                  paymentType: "pelunasan",
                },
              },
            ],
          },
        })
      )
    ).json();
    expect(conflictPaySync.results[0].status).toBe("conflict_recorded");

    const allPayAfterConflict = await db
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, tenantAId), eq(payments.orderId, createdOrderId)));
    expect(allPayAfterConflict).toHaveLength(3);
    expect(allPayAfterConflict.filter((p) => p.conflictFlag)).toHaveLength(1);
    expect(allPayAfterConflict.filter((p) => !p.conflictFlag)).toHaveLength(2);

    // Pastikan penanda konflik pembayaran muncul di API daftar order, detail order, dan pembayaran order (Owner),
    // tetapi tetap tersembunyi untuk Staf Produksi!
    const ordersListOwner = await (
      await getOrders(makeRequest("/api/orders", { tenantToken: ownerAToken }))
    ).json();
    const flaggedOrderInList = ordersListOwner.orders.find(
      (o: { id: string }) => o.id === createdOrderId
    );
    expect(flaggedOrderInList.hasPaymentConflict).toBe(true);
    expect(flaggedOrderInList.paymentConflictCount).toBe(1);

    const ordersListStaf = await (
      await getOrders(makeRequest("/api/orders", { tenantToken: stafAToken }))
    ).json();
    const stafOrderInList = ordersListStaf.orders.find(
      (o: { id: string }) => o.id === createdOrderId
    );
    expect(stafOrderInList.hasPaymentConflict).toBeUndefined();

    const orderDetailOwner = await (
      await getOrderById(
        makeRequest(`/api/orders/${createdOrderId}`, { tenantToken: ownerAToken }),
        { params: Promise.resolve({ id: createdOrderId }) }
      )
    ).json();
    expect(orderDetailOwner.order.hasPaymentConflict).toBe(true);
    expect(orderDetailOwner.order.paymentConflictCount).toBe(1);
    expect(orderDetailOwner.order.paidTotal).toBe(21000);
    expect(
      orderDetailOwner.payments.some(
        (p: { conflictFlag?: boolean; conflictNote?: string | null }) =>
          p.conflictFlag === true && Boolean(p.conflictNote)
      )
    ).toBe(true);

    const orderPaymentsOwner = await (
      await getOrderPayments(
        makeRequest(`/api/orders/${createdOrderId}/payments`, { tenantToken: ownerAToken }),
        { params: Promise.resolve({ id: createdOrderId }) }
      )
    ).json();
    expect(orderPaymentsOwner.hasPaymentConflict).toBe(true);
    expect(orderPaymentsOwner.paymentConflictCount).toBe(1);
    expect(orderPaymentsOwner.paidTotal).toBe(21000);

    // 4. Konflik status offline: server sudah maju ke dicuci -> dikeringkan; perangkat offline kirim 'dicuci'
    //    -> server tetap di 'dikeringkan' (transisi sah terakhir menang), riwayat menyimpan keduanya!
    await patchOrderStatus(
      makeRequest(`/api/orders/${createdOrderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "dicuci" },
      }),
      { params: Promise.resolve({ id: createdOrderId }) }
    );
    await patchOrderStatus(
      makeRequest(`/api/orders/${createdOrderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "dikeringkan" },
      }),
      { params: Promise.resolve({ id: createdOrderId }) }
    );

    const statusConflictRes = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: stafAToken,
          body: {
            operations: [
              {
                type: "update_status",
                payload: {
                  clientUuid: crypto.randomUUID(),
                  orderId: createdOrderId,
                  toStatus: "dicuci",
                },
              },
            ],
          },
        })
      )
    ).json();
    expect(statusConflictRes.results[0].status).toBe("conflict_recorded");

    const [orderAfterConflict] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, createdOrderId))
      .limit(1);
    expect(orderAfterConflict.currentStatus).toBe("dikeringkan");

    const historyRows = await db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, createdOrderId));
    expect(
      historyRows.some(
        (h) =>
          h.source === "offline" &&
          h.reason === "Konflik sinkronisasi offline — tidak diterapkan" &&
          Boolean(h.conflictNote)
      )
    ).toBe(true);

    // Cek API detail order menandai konflik secara eksplisit & timeline publik menyaring konflik tidak diterapkan
    const detailAfterConflict = await (
      await getOrderById(
        makeRequest(`/api/orders/${createdOrderId}`, { tenantToken: ownerAToken }),
        { params: Promise.resolve({ id: createdOrderId }) }
      )
    ).json();
    const conflictItem = detailAfterConflict.history.find(
      (h: { isConflict?: boolean }) => h.isConflict === true
    );
    expect(conflictItem).toBeDefined();
    expect(conflictItem.reason).toBe("Konflik sinkronisasi offline — tidak diterapkan");

    const publicTrack = await (
      await publicTrackOrder(
        makeRequest(`/api/public/track/${orderAfterConflict.publicTrackingToken}`),
        { params: Promise.resolve({ token: orderAfterConflict.publicTrackingToken }) }
      )
    ).json();
    expect(publicTrack.timeline.every((t: { toStatus: string }, i: number, arr: Array<{ toStatus: string }>) =>
      !(i > 0 && arr[i - 1].toStatus === "dikeringkan" && t.toStatus === "dicuci")
    )).toBe(true);

    // 5. Staf produksi ditolak menyinkronkan create_order & record_payment
    const stafSyncBlocked = await (
      await postOfflineSync(
        makeRequest("/api/sync/offline", {
          method: "POST",
          tenantToken: stafAToken,
          body: {
            operations: [
              {
                type: "record_payment",
                payload: {
                  clientUuid: crypto.randomUUID(),
                  orderId: createdOrderId,
                  amount: 1000,
                  method: "tunai",
                  paymentType: "dp",
                },
              },
            ],
          },
        })
      )
    ).json();
    expect(stafSyncBlocked.results[0].status).toBe("rejected");
    expect(stafSyncBlocked.results[0].code).toBe("FORBIDDEN_ROLE");
  });

  it("US-12 (Kuota 149->150->151): Tenant Gratis di 150/150 ditolak membuat order baru, tetapi order berjalan tetap bisa diselesaikan dan dibayar sampai lunas", async () => {
    // 1. Cek Tenant C di 149/150 (peringatan 80%)
    const me149 = await (
      await tenantMe(makeRequest("/api/auth/me", { tenantToken: ownerCToken }))
    ).json();
    expect(me149.quotas.orders.used).toBe(149);
    expect(me149.quotas.orders.limit).toBe(150);
    expect(me149.quotas.orders.indicator).toBe("peringatan_80");

    // 2. Order ke-150 BERHASIL
    const ord150 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          customerId: customerCId,
          items: [{ serviceId: svcCKiloanId, quantity: 2 }],
        },
      })
    );
    expect(ord150.status).toBe(201);

    // 3. Order ke-151 DITOLAK (403 ORDER_QUOTA_EXCEEDED) dengan pesan kuota jelas
    const ord151 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          customerId: customerCId,
          items: [{ serviceId: svcCKiloanId, quantity: 2 }],
        },
      })
    );
    expect(ord151.status).toBe(403);
    const ord151Body = await ord151.json();
    expect(ord151Body.code).toBe("ORDER_QUOTA_EXCEEDED");
    expect(ord151Body.error).toContain("150/150");

    // 4. Order berjalan (ORD-QUOTA-149) TETAP bisa diubah statusnya & dibayar sampai lunas + sudah_diambil!
    for (const nextSt of ["dikeringkan", "siap_diambil"] as const) {
      const stRes = await patchOrderStatus(
        makeRequest(`/api/orders/${runningOrderCId}/status`, {
          method: "PATCH",
          tenantToken: ownerCToken,
          body: { toStatus: nextSt },
        }),
        { params: Promise.resolve({ id: runningOrderCId }) }
      );
      expect(stRes.status).toBe(200);
    }

    const payCRes = await postOrderPayments(
      makeRequest(`/api/orders/${runningOrderCId}/payments`, {
        method: "POST",
        tenantToken: ownerCToken,
        body: { amount: 18000, method: "tunai", paymentType: "penuh" },
      }),
      { params: Promise.resolve({ id: runningOrderCId }) }
    );
    expect(payCRes.status).toBe(201);
    expect((await payCRes.json()).remainingBalance).toBe(0);

    const pickupCRes = await patchOrderStatus(
      makeRequest(`/api/orders/${runningOrderCId}/status`, {
        method: "PATCH",
        tenantToken: ownerCToken,
        body: { toStatus: "sudah_diambil" },
      }),
      { params: Promise.resolve({ id: runningOrderCId }) }
    );
    expect(pickupCRes.status).toBe(200);

    // 5. Batas paket Gratis lain:
    //    - Tidak boleh tambah role staf_produksi (butuh Tumbuh)
    //    - Maks 2 pengguna (owner + 1 kasir)
    //    - Maks 10 layanan aktif
    //    - Tanpa export CSV (403) & laporan maksimal 7 hari terakhir (403 untuk 15 hari lalu)
    const stafOnGratis = await postTenantUsers(
      makeRequest("/api/tenant/users", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          name: "Staf Gratis",
          identifier: "081277771111",
          password: "Password123!",
          role: "staf_produksi",
        },
      })
    );
    expect(stafOnGratis.status).toBe(403);

    const kasir1OnGratis = await postTenantUsers(
      makeRequest("/api/tenant/users", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          name: "Kasir 1 Gratis",
          identifier: "081277771112",
          password: "Password123!",
          role: "kasir",
        },
      })
    );
    expect(kasir1OnGratis.status).toBe(201);

    const kasir2Blocked = await postTenantUsers(
      makeRequest("/api/tenant/users", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          name: "Kasir 2 Kelebihan",
          identifier: "081277771113",
          password: "Password123!",
          role: "kasir",
        },
      })
    );
    expect(kasir2Blocked.status).toBe(403);
    expect((await kasir2Blocked.json()).code).toBe("USER_LIMIT_EXCEEDED");

    // Tambah 9 layanan lagi (total 10), layanan ke-11 ditolak (403 SERVICE_LIMIT_EXCEEDED)
    for (let i = 2; i <= 10; i++) {
      const sRes = await postServices(
        makeRequest("/api/services", {
          method: "POST",
          tenantToken: ownerCToken,
          body: {
            name: `Layanan Gratis ${i}`,
            type: "satuan",
            price: 5000,
            unit: "pcs",
            standardDurationHours: 24,
          },
        })
      );
      expect(sRes.status).toBe(201);
    }
    const svc11Blocked = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerCToken,
        body: {
          name: "Layanan Ke-11",
          type: "satuan",
          price: 5000,
          unit: "pcs",
          standardDurationHours: 24,
        },
      })
    );
    expect(svc11Blocked.status).toBe(403);
    expect((await svc11Blocked.json()).code).toBe("SERVICE_LIMIT_EXCEEDED");

    // Export CSV ditolak di paket Gratis (403)
    const csvGratis = await exportCsvReport(
      makeRequest("/api/reports/export", { tenantToken: ownerCToken })
    );
    expect(csvGratis.status).toBe(403);
    expect((await csvGratis.json()).code).toBe("CSV_EXPORT_REQUIRES_DASAR");

    // Laporan 15 hari lalu ditolak di paket Gratis (maks 7 hari)
    const oldDate = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const oldReport = await getDailyReport(
      makeRequest(`/api/reports/daily?date=${oldDate}`, { tenantToken: ownerCToken })
    );
    expect(oldReport.status).toBe(403);
    expect((await oldReport.json()).code).toBe("REPORT_WINDOW_EXCEEDED");
  });

  it("US-12 & Billing Manual: Trial berakhir turun otomatis ke Gratis tanpa hapus data; invoice manual diterbitkan & dikonfirmasi admin -> paket Dasar aktif + Export CSV terbuka", async () => {
    const db = getDb();

    // 1. Majukan trial Tenant A melewati hari ke-14 (set trial_ends_at ke masa lalu)
    await db
      .update(tenants)
      .set({ trialEndsAt: new Date(Date.now() - 24 * 60 * 60 * 1000) })
      .where(eq(tenants.id, tenantAId));

    // Login ulang -> otomatis turun ke Gratis tanpa menghapus order lama
    const postTrialToken = await loginTenant("081211112222", "OwnerA123!");
    const mePostTrial = await (
      await tenantMe(makeRequest("/api/auth/me", { tenantToken: postTrialToken }))
    ).json();
    expect(mePostTrial.tenant.plan).toBe("gratis");
    expect(mePostTrial.tenant.effectivePlan).toBe("gratis");
    expect(mePostTrial.tenant.status).toBe("aktif");

    // Pastikan order lama Tenant A tetap terbaca utuh (nol data hilang)
    const oldOrders = await (
      await getOrders(makeRequest("/api/orders", { tenantToken: postTrialToken }))
    ).json();
    expect(oldOrders.orders.length).toBeGreaterThanOrEqual(1);

    // 2. Owner A menerbitkan invoice manual naik ke paket Dasar (Rp49.000, QRIS statis)
    const invRes = await postInvoice(
      makeRequest("/api/billing/invoices", {
        method: "POST",
        tenantToken: postTrialToken,
        body: {
          targetPlan: "dasar",
          manualPaymentMethod: "qris_statis",
          transferProofUrl: "bukti-qris-20261204",
          notes: "Sudah bayar QRIS statis",
        },
      })
    );
    expect(invRes.status).toBe(201);
    const invoiceId = (await invRes.json()).invoice.id as string;

    // Sebelum konfirmasi admin, paket masih Gratis & CSV masih ditolak (403)
    expect(
      (await exportCsvReport(makeRequest("/api/reports/export", { tenantToken: postTrialToken })))
        .status
    ).toBe(403);

    // GET /api/billing/invoices/[id]: owner membaca invoicenya sendiri (200), tenant lain 404 (bukan 405), kasir/staf 403
    const ownInvGet = await getInvoiceById(
      makeRequest(`/api/billing/invoices/${invoiceId}`, { tenantToken: postTrialToken }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(ownInvGet.status).toBe(200);
    expect((await ownInvGet.json()).invoice.id).toBe(invoiceId);

    const crossTenantInvGet = await getInvoiceById(
      makeRequest(`/api/billing/invoices/${invoiceId}`, { tenantToken: ownerCToken }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(crossTenantInvGet.status).toBe(404);

    expect(
      (
        await getInvoiceById(
          makeRequest(`/api/billing/invoices/${invoiceId}`, { tenantToken: kasirAToken }),
          { params: Promise.resolve({ id: invoiceId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getInvoiceById(
          makeRequest(`/api/billing/invoices/${invoiceId}`, { tenantToken: stafAToken }),
          { params: Promise.resolve({ id: invoiceId }) }
        )
      ).status
    ).toBe(403);

    // Isolasi invoice: Tenant C tidak boleh melampirkan bukti ke invoice milik Tenant A (404)
    expect(
      (
        await patchInvoiceProof(
          makeRequest(`/api/billing/invoices/${invoiceId}`, {
            method: "PATCH",
            tenantToken: ownerCToken,
            body: { transferProofUrl: "hack-tenant-c" },
          }),
          { params: Promise.resolve({ id: invoiceId }) }
        )
      ).status
    ).toBe(404);

    // Staf produksi & kasir ditolak akses /api/billing (403)
    expect(
      (await getBilling(makeRequest("/api/billing", { tenantToken: stafAToken }))).status
    ).toBe(403);
    expect(
      (await getBilling(makeRequest("/api/billing", { tenantToken: kasirAToken }))).status
    ).toBe(403);

    // Support admin ditolak mengonfirmasi invoice (403)
    expect(
      (
        await adminConfirmInvoice(
          makeRequest(`/api/admin/invoices/${invoiceId}/confirm`, {
            method: "POST",
            adminToken: supportToken,
            body: { reason: "Coba konfirmasi support" },
          }),
          { params: Promise.resolve({ id: invoiceId }) }
        )
      ).status
    ).toBe(403);

    // 3. Superadmin mengonfirmasi invoice manual -> invoice lunas, paket Dasar aktif, audit & plan_changes tercatat!
    const confirmRes = await adminConfirmInvoice(
      makeRequest(`/api/admin/invoices/${invoiceId}/confirm`, {
        method: "POST",
        adminToken: superadminToken,
        body: { reason: "Pembayaran QRIS statis Rp49.000 masuk mutasi" },
      }),
      { params: Promise.resolve({ id: invoiceId }) }
    );
    expect(confirmRes.status).toBe(200);

    // Sekarang Owner A berada di paket Dasar dan bisa ekspor CSV (200 text/csv)!
    const csvOk = await exportCsvReport(
      makeRequest("/api/reports/export", { tenantToken: postTrialToken })
    );
    expect(csvOk.status).toBe(200);
    expect(csvOk.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvOk.text();
    expect(csvText).toContain("tipe,tanggal_utc,referensi");
  });

  it("Admin v0 A4–A6 (US-A3, US-A4, US-A5, US-A6): Kelola paket/trial/pilot, kunci modul Kelontong/Bucket 'Segera', dan suspend/reactivate beralasan tanpa merusak data", async () => {
    const db = getDb();

    // 1. A4 — Tenant Owner & Support ditolak (403), alasan kosong ditolak (400), Superadmin perpanjang trial +7 hari & beri/cabut pilot
    expect(
      (
        await adminTenantPlan(
          makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
            method: "POST",
            tenantToken: ownerAToken,
            body: { action: "grant_pilot", reason: "Owner mencoba akses admin" },
          }),
          { params: Promise.resolve({ id: tenantCId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await adminTenantPlan(
          makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
            method: "POST",
            adminToken: supportToken,
            body: { action: "grant_pilot", reason: "Support tidak berwenang" },
          }),
          { params: Promise.resolve({ id: tenantCId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await adminTenantPlan(
          makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
            method: "POST",
            adminToken: superadminToken,
            body: { action: "change_plan", plan: "dasar", reason: "" },
          }),
          { params: Promise.resolve({ id: tenantCId }) }
        )
      ).status
    ).toBe(400);

    // Beri akses pilot ke Tenant C (Gratis) -> pilot_flag = true, effectivePlan = tumbuh
    const grantPilot = await adminTenantPlan(
      makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "grant_pilot", reason: "Masuk gelombang pilot Fase 2" },
      }),
      { params: Promise.resolve({ id: tenantCId }) }
    );
    expect(grantPilot.status).toBe(200);
    const granted = await grantPilot.json();
    expect(granted.tenant.pilotFlag).toBe(true);
    expect(granted.tenant.effectivePlan).toBe("tumbuh");

    // Cabut akses pilot -> kembali ke paket publik (gratis) tanpa kehilangan data
    const revokePilot = await adminTenantPlan(
      makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "revoke_pilot", reason: "Masa pilot selesai" },
      }),
      { params: Promise.resolve({ id: tenantCId }) }
    );
    expect(revokePilot.status).toBe(200);
    const revoked = await revokePilot.json();
    expect(revoked.tenant.pilotFlag).toBe(false);
    expect(revoked.tenant.effectivePlan).toBe("gratis");

    // Perpanjang trial +7 hari dengan alasan tercatat
    const extendRes = await adminTenantPlan(
      makeRequest(`/api/admin/tenants/${tenantCId}/plan`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "extend_trial", days: 7, reason: "Tambahan evaluasi kasir" },
      }),
      { params: Promise.resolve({ id: tenantCId }) }
    );
    expect(extendRes.status).toBe(200);
    expect((await extendRes.json()).tenant.remainingTrialDays).toBeGreaterThanOrEqual(7);

    // 2. A5 — Modul Kelontong & Bucket (Segera) DITOLAK (403) bahkan oleh Superadmin & tercatat di audit log
    for (const lockedMod of ["kelontong", "bucket"] as const) {
      const modRes = await adminTenantModules(
        makeRequest(`/api/admin/tenants/${tenantCId}/modules`, {
          method: "PATCH",
          adminToken: superadminToken,
          body: { module: lockedMod, isActive: true },
        }),
        { params: Promise.resolve({ id: tenantCId }) }
      );
      expect(modRes.status).toBe(403);
      expect((await modRes.json()).code).toBe("MODULE_LOCKED_SEGERA");

      const [dbMod] = await db
        .select()
        .from(tenantModules)
        .where(and(eq(tenantModules.tenantId, tenantCId), eq(tenantModules.module, lockedMod)))
        .limit(1);
      expect(dbMod.isActive).toBe(false);
    }

    // Modul Laundry bisa di-toggle oleh Superadmin
    const toggleOff = await adminTenantModules(
      makeRequest(`/api/admin/tenants/${tenantCId}/modules`, {
        method: "PATCH",
        adminToken: superadminToken,
        body: { module: "laundry", isActive: false, reason: "Pemeliharaan sementara" },
      }),
      { params: Promise.resolve({ id: tenantCId }) }
    );
    expect(toggleOff.status).toBe(200);

    const toggleOn = await adminTenantModules(
      makeRequest(`/api/admin/tenants/${tenantCId}/modules`, {
        method: "PATCH",
        adminToken: superadminToken,
        body: { module: "laundry", isActive: true, reason: "Pemeliharaan selesai" },
      }),
      { params: Promise.resolve({ id: tenantCId }) }
    );
    expect(toggleOn.status).toBe(200);

    // 3. A6 — Suspend & Reactivate (US-A6)
    // Tenant D hasil seed sudah dalam status suspend -> percobaan login terblokir (403) dengan alasan jelas
    const suspendedLogin = await tenantLogin(
      makeRequest("/api/auth/login", {
        method: "POST",
        body: { identifier: "081277770002", password: "OwnerD123!" },
      })
    );
    expect(suspendedLogin.status).toBe(403);
    const suspendedBody = await suspendedLogin.json();
    expect(suspendedBody.code).toBe("TENANT_SUSPENDED");
    expect(suspendedBody.error).toContain("ditangguhkan");

    // Reactivate Tenant D -> login kembali berhasil & paket Dasar tetap utuh
    const reactivateD = await adminTenantStatus(
      makeRequest(`/api/admin/tenants/${tenantDId}/status`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "reactivate", reason: "Akun diverifikasi ulang" },
      }),
      { params: Promise.resolve({ id: tenantDId }) }
    );
    expect(reactivateD.status).toBe(200);

    const restoredTokenD = await loginTenant("081277770002", "OwnerD123!");
    const meD = await (
      await tenantMe(makeRequest("/api/auth/me", { tenantToken: restoredTokenD }))
    ).json();
    expect(meD.tenant.plan).toBe("dasar");
    expect(meD.tenant.status).toBe("aktif");

    // Suspend dengan alasan kosong ditolak (400 SUSPEND_REASON_REQUIRED)
    const emptySuspend = await adminTenantStatus(
      makeRequest(`/api/admin/tenants/${tenantDId}/status`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "suspend", reason: "" },
      }),
      { params: Promise.resolve({ id: tenantDId }) }
    );
    expect(emptySuspend.status).toBe(400);
    expect((await emptySuspend.json()).code).toBe("SUSPEND_REASON_REQUIRED");

    // Suspend Tenant D dengan alasan sah -> sesi aktif sebelumnya (restoredTokenD) langsung dicabut (401)!
    const okSuspend = await adminTenantStatus(
      makeRequest(`/api/admin/tenants/${tenantDId}/status`, {
        method: "POST",
        adminToken: superadminToken,
        body: { action: "suspend", reason: "Pelanggaran ketentuan uji" },
      }),
      { params: Promise.resolve({ id: tenantDId }) }
    );
    expect(okSuspend.status).toBe(200);

    expect(
      (await tenantMe(makeRequest("/api/auth/me", { tenantToken: restoredTokenD }))).status
    ).toBe(401);

    // Data & audit log Tenant D tetap terbaca di Detail Admin A2
    const detailD = await (
      await adminTenantDetail(
        makeRequest(`/api/admin/tenants/${tenantDId}`, { adminToken: supportToken }),
        { params: Promise.resolve({ id: tenantDId }) }
      )
    ).json();
    expect(detailD.tenant.status).toBe("suspend");
    expect(detailD.quotas.services.active).toBe(1);
    expect(detailD.auditLogs.some((l: { action: string }) => l.action === "tenant_suspended")).toBe(
      true
    );

    // Pastikan seluruh aksi A4–A5 tercatat di plan_changes & admin_audit_logs
    const pcRows = await db.select().from(planChanges).where(eq(planChanges.tenantId, tenantCId));
    expect(pcRows.some((r) => r.changeType === "pilot_diberi")).toBe(true);
    expect(pcRows.some((r) => r.changeType === "pilot_dicabut")).toBe(true);
    expect(pcRows.some((r) => r.changeType === "trial_diperpanjang")).toBe(true);

    const blockedModLogs = await db
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.action, "blocked_segera_module_activation"));
    expect(blockedModLogs.length).toBeGreaterThanOrEqual(2);
  });

  it("US-A5 (Guard Modul Operasional): Saat modul Laundry nonaktif, seluruh endpoint tulis operasional ditolak 403 MODULE_INACTIVE, endpoint baca tetap jalan, dan pulih saat diaktifkan kembali", async () => {
    const db = getDb();
    const ownerBToken = await loginTenant("081299998888", "OwnerB123!");
    const [svcB] = await db.select().from(services).where(eq(services.tenantId, tenantBId)).limit(1);
    const [custB] = await db.select().from(customers).where(eq(customers.tenantId, tenantBId)).limit(1);
    const [ordB] = await db.select().from(orders).where(eq(orders.tenantId, tenantBId)).limit(1);

    // 1. Admin menonaktifkan modul Laundry Tenant B
    const offRes = await adminTenantModules(
      makeRequest(`/api/admin/tenants/${tenantBId}/modules`, {
        method: "PATCH",
        adminToken: superadminToken,
        body: { module: "laundry", isActive: false, reason: "Uji guard modul nonaktif" },
      }),
      { params: Promise.resolve({ id: tenantBId }) }
    );
    expect(offRes.status).toBe(200);

    // 2. Seluruh endpoint TULIS operasional ditolak 403 MODULE_INACTIVE
    const blockedWrites = [
      await postOrders(
        makeRequest("/api/orders", {
          method: "POST",
          tenantToken: ownerBToken,
          body: { customerId: custB.id, items: [{ serviceId: svcB.id, quantity: 2 }] },
        })
      ),
      await patchOrderById(
        makeRequest(`/api/orders/${ordB.id}`, {
          method: "PATCH",
          tenantToken: ownerBToken,
          body: { estimatedCompletionAt: new Date().toISOString() },
        }),
        { params: Promise.resolve({ id: ordB.id }) }
      ),
      await patchOrderStatus(
        makeRequest(`/api/orders/${ordB.id}/status`, {
          method: "PATCH",
          tenantToken: ownerBToken,
          body: { toStatus: "dikeringkan" },
        }),
        { params: Promise.resolve({ id: ordB.id }) }
      ),
      await postPayments(
        makeRequest("/api/payments", {
          method: "POST",
          tenantToken: ownerBToken,
          body: { orderId: ordB.id, amount: 5000, method: "tunai", paymentType: "dp" },
        })
      ),
      await postOrderPayments(
        makeRequest(`/api/orders/${ordB.id}/payments`, {
          method: "POST",
          tenantToken: ownerBToken,
          body: { amount: 5000, method: "tunai", paymentType: "dp" },
        }),
        { params: Promise.resolve({ id: ordB.id }) }
      ),
      await postWhatsappClick(
        makeRequest(`/api/orders/${ordB.id}/whatsapp-click`, {
          method: "POST",
          tenantToken: ownerBToken,
          body: { templateType: "siap_diambil" },
        }),
        { params: Promise.resolve({ id: ordB.id }) }
      ),
      await postCustomers(
        makeRequest("/api/customers", {
          method: "POST",
          tenantToken: ownerBToken,
          body: { name: "Pelanggan Saat Off", whatsapp: "081988887777" },
        })
      ),
      await patchCustomerById(
        makeRequest(`/api/customers/${custB.id}`, {
          method: "PATCH",
          tenantToken: ownerBToken,
          body: { notes: "Diubah saat off" },
        }),
        { params: Promise.resolve({ id: custB.id }) }
      ),
      await postServices(
        makeRequest("/api/services", {
          method: "POST",
          tenantToken: ownerBToken,
          body: {
            name: "Layanan Saat Off",
            type: "satuan",
            price: 10000,
            unit: "pcs",
            standardDurationHours: 24,
          },
        })
      ),
      await patchServiceById(
        makeRequest(`/api/services/${svcB.id}`, {
          method: "PATCH",
          tenantToken: ownerBToken,
          body: { price: 99000 },
        }),
        { params: Promise.resolve({ id: svcB.id }) }
      ),
    ];

    for (const res of blockedWrites) {
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.code).toBe("MODULE_INACTIVE");
      expect(body.error).toContain("dinonaktifkan");
    }

    // 3. POST /api/sync/offline menolak setiap operasi tulis dengan status 'rejected' & code 'MODULE_INACTIVE'
    const syncOffRes = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                clientUuid: crypto.randomUUID(),
                customerId: custB.id,
                items: [{ serviceId: svcB.id, quantity: 2 }],
              },
            },
            {
              type: "update_status",
              payload: {
                clientUuid: crypto.randomUUID(),
                orderId: ordB.id,
                toStatus: "dikeringkan",
              },
            },
            {
              type: "record_payment",
              payload: {
                clientUuid: crypto.randomUUID(),
                orderId: ordB.id,
                amount: 1000,
                method: "tunai",
                paymentType: "dp",
              },
            },
          ],
        },
      })
    );
    expect(syncOffRes.status).toBe(200);
    const syncOffBody = await syncOffRes.json();
    expect(syncOffBody.results).toHaveLength(3);
    for (const r of syncOffBody.results) {
      expect(r.status).toBe("rejected");
      expect(r.code).toBe("MODULE_INACTIVE");
    }

    // 4. Endpoint BACA (GET) TETAP BERJALAN saat modul Laundry nonaktif
    expect((await getOrders(makeRequest("/api/orders", { tenantToken: ownerBToken }))).status).toBe(200);
    expect(
      (
        await getOrderById(
          makeRequest(`/api/orders/${ordB.id}`, { tenantToken: ownerBToken }),
          { params: Promise.resolve({ id: ordB.id }) }
        )
      ).status
    ).toBe(200);
    expect(
      (await getCustomers(makeRequest("/api/customers", { tenantToken: ownerBToken }))).status
    ).toBe(200);
    expect(
      (await getServices(makeRequest("/api/services", { tenantToken: ownerBToken }))).status
    ).toBe(200);
    expect(
      (await getPayments(makeRequest("/api/payments", { tenantToken: ownerBToken }))).status
    ).toBe(200);
    expect(
      (await getDailyReport(makeRequest("/api/reports/daily", { tenantToken: ownerBToken }))).status
    ).toBe(200);

    // 5. Setelah Admin mengaktifkan kembali modul Laundry -> operasi tulis pulih sepenuhnya!
    const onRes = await adminTenantModules(
      makeRequest(`/api/admin/tenants/${tenantBId}/modules`, {
        method: "PATCH",
        adminToken: superadminToken,
        body: { module: "laundry", isActive: true, reason: "Aktifkan kembali pasca uji" },
      }),
      { params: Promise.resolve({ id: tenantBId }) }
    );
    expect(onRes.status).toBe(200);

    const newOrderAfterOn = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          customerId: custB.id,
          items: [{ serviceId: svcB.id, quantity: 2 }],
          paymentMode: "dp",
          initialPaymentAmount: 10000,
          initialPaymentMethod: "tunai",
        },
      })
    );
    expect(newOrderAfterOn.status).toBe(201);
    const createdBId = (await newOrderAfterOn.json()).order.id as string;

    const statusAfterOn = await patchOrderStatus(
      makeRequest(`/api/orders/${createdBId}/status`, {
        method: "PATCH",
        tenantToken: ownerBToken,
        body: { toStatus: "dicuci" },
      }),
      { params: Promise.resolve({ id: createdBId }) }
    );
    expect(statusAfterOn.status).toBe(200);

    const payAfterOn = await postPayments(
      makeRequest("/api/payments", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          orderId: createdBId,
          amount: 14000,
          method: "qris_statis",
          paymentType: "pelunasan",
        },
      })
    );
    expect(payAfterOn.status).toBe(201);
  });
});
