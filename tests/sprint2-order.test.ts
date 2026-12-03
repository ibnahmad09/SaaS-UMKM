import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { resetDatabase } from "@/db/reset";
import { seedDatabase } from "@/db/seed";
import { adminAuditLogs, customers, orders, services } from "@/db/schema";
import { ADMIN_SESSION_COOKIE, TENANT_SESSION_COOKIE } from "@/lib/auth";
import {
  calculateEstimatedCompletion,
  isWithinOperatingHours,
} from "@/lib/operating-hours";

import { POST as tenantLogin } from "@/app/api/auth/login/route";
import { POST as adminLogin } from "@/app/api/admin/auth/login/route";
import { GET as getCustomers, POST as postCustomers } from "@/app/api/customers/route";
import {
  GET as getCustomerById,
  PATCH as patchCustomerById,
} from "@/app/api/customers/[id]/route";
import { GET as getOrders, POST as postOrders } from "@/app/api/orders/route";
import { GET as getOrderById, PATCH as patchOrderById } from "@/app/api/orders/[id]/route";
import { PATCH as patchOrderStatus } from "@/app/api/orders/[id]/status/route";
import {
  GET as getOrderPayments,
  POST as postOrderPayments,
} from "@/app/api/orders/[id]/payments/route";
import { PATCH as patchServiceById } from "@/app/api/services/[id]/route";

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

describe("Suite Uji Sprint 2 — Order Core, Pelanggan, Status 6 Tahap, & Pembayaran (US-3, US-4, US-6, US-7)", () => {
  let tenantAId: string;
  let tenantBId: string;
  let ownerAToken: string;
  let kasirAToken: string;
  let stafAToken: string;
  let ownerBToken: string;
  let superadminToken: string;

  let svcAKiloanId: string;
  let svcASatuanId: string;
  let svcAPaketId: string;
  let svcBKiloanId: string;
  let customerAId: string;
  let customerBId: string;
  let orderBId: string;

  beforeAll(async () => {
    await resetDatabase();
    const seeded = await seedDatabase();
    tenantAId = seeded.tenantA.id;
    tenantBId = seeded.tenantB.id;

    ownerAToken = await loginTenant("081211112222", "OwnerA123!");
    kasirAToken = await loginTenant("081211113333", "KasirA123!");
    stafAToken = await loginTenant("081211114444", "StafA123!");
    ownerBToken = await loginTenant("081299998888", "OwnerB123!");
    superadminToken = await loginAdmin("superadmin@malldigital.id", "Admin123!");

    const db = getDb();
    const svcsA = await db.select().from(services).where(eq(services.tenantId, tenantAId));
    svcAKiloanId = svcsA.find((s) => s.type === "kiloan")!.id;
    svcASatuanId = svcsA.find((s) => s.type === "satuan")!.id;
    svcAPaketId = svcsA.find((s) => s.type === "paket")!.id;

    const svcsB = await db.select().from(services).where(eq(services.tenantId, tenantBId));
    svcBKiloanId = svcsB[0].id;

    const [custA] = await db.select().from(customers).where(eq(customers.tenantId, tenantAId)).limit(1);
    const [custB] = await db.select().from(customers).where(eq(customers.tenantId, tenantBId)).limit(1);
    const [ordB] = await db.select().from(orders).where(eq(orders.tenantId, tenantBId)).limit(1);
    customerAId = custA.id;
    customerBId = custB.id;
    orderBId = ordB.id;
  });

  afterAll(async () => {
    await closeDb();
  });

  it("US-3: CRUD pelanggan, catatan alergi, peringatan duplikat WA lintas format, pencarian cepat, dan riwayat cucian pelanggan", async () => {
    // 1. Tambah pelanggan dengan catatan alergi deterjen
    const createRes = await postCustomers(
      makeRequest("/api/customers", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          name: "Pak Bambang",
          whatsapp: "0815-1111-2222",
          shortAddress: "Jl. Dago No. 9",
          notes: "Alergi deterjen pewangi kuat",
        },
      })
    );
    expect(createRes.status).toBe(201);
    const createdCust = (await createRes.json()).customer;
    expect(createdCust.notes).toBe("Alergi deterjen pewangi kuat");

    // 2. Pencarian cepat berdasarkan sebagian nama & nomor WA
    const searchName = await (
      await getCustomers(makeRequest("/api/customers?q=Bambang", { tenantToken: kasirAToken }))
    ).json();
    expect(searchName.customers.some((c: { id: string }) => c.id === createdCust.id)).toBe(true);

    const searchPhone = await (
      await getCustomers(makeRequest("/api/customers?q=08151111", { tenantToken: kasirAToken }))
    ).json();
    expect(searchPhone.customers.some((c: { id: string }) => c.id === createdCust.id)).toBe(true);

    // 3. Peringatan duplikat nomor WhatsApp dalam tenant yang sama (format berbeda +62 vs 08)
    const dupRes = await postCustomers(
      makeRequest("/api/customers", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          name: "Bambang Duplikat",
          whatsapp: "+62 815 1111 2222",
        },
      })
    );
    expect(dupRes.status).toBe(409);
    const dupData = await dupRes.json();
    expect(dupData.code).toBe("DUPLICATE_CUSTOMER_WHATSAPP");
    expect(dupData.existingCustomer.id).toBe(createdCust.id);

    // 4. Update catatan pelanggan berhasil, tetapi update ke nomor milik pelanggan lain ditolak 409
    const patchOk = await patchCustomerById(
      makeRequest(`/api/customers/${createdCust.id}`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: { notes: "Alergi pewangi; pisahkan baju putih" },
      }),
      { params: Promise.resolve({ id: createdCust.id }) }
    );
    expect(patchOk.status).toBe(200);

    const patchDup = await patchCustomerById(
      makeRequest(`/api/customers/${createdCust.id}`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: { whatsapp: "081300001111" }, // nomor milik Ibu Dewi di Tenant A
      }),
      { params: Promise.resolve({ id: createdCust.id }) }
    );
    expect(patchDup.status).toBe(409);

    // 5. Riwayat cucian per pelanggan tersedia di GET /api/customers/[id]
    const historyRes = await getCustomerById(
      makeRequest(`/api/customers/${customerAId}`, { tenantToken: kasirAToken }),
      { params: Promise.resolve({ id: customerAId }) }
    );
    expect(historyRes.status).toBe(200);
    const historyData = await historyRes.json();
    expect(historyData.customer.id).toBe(customerAId);
    expect(Array.isArray(historyData.orders)).toBe(true);
    expect(historyData.orders.length).toBeGreaterThanOrEqual(1);
    expect(historyData.orders[0].tenantId).toBe(tenantAId);
  });

  it("US-4: Estimasi selesai tidak pernah jatuh di luar jam operasional outlet (termasuk lewat jam tutup & hari libur)", () => {
    const operatingHours = {
      open: "08:00",
      close: "20:00",
      days: ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu"],
      timezoneOffsetMinutes: 420, // WIB (UTC+7)
    };

    // Skenario 1: Diterima Selasa 15:00 WIB + durasi panjang 36 jam -> mentah Kamis 03:00 WIB (di luar 08:00-20:00)
    // Harus digeser ke Kamis 08:00 WIB (01:00 UTC)
    const tuesday15Wib = new Date("2026-12-01T08:00:00.000Z"); // Selasa 15:00 WIB
    const est1 = calculateEstimatedCompletion(tuesday15Wib, 36, operatingHours);
    expect(isWithinOperatingHours(est1, operatingHours)).toBe(true);
    expect(est1.toISOString()).toBe("2026-12-03T01:00:00.000Z"); // Kamis 08:00 WIB

    // Skenario 2: Diterima Sabtu 16:00 WIB + durasi 6 jam -> mentah Sabtu 22:00 WIB (lewat tutup 20:00, Minggu tutup!)
    // Harus melompati Minggu ke Senin 08:00 WIB (01:00 UTC)
    const saturday16Wib = new Date("2026-12-05T09:00:00.000Z"); // Sabtu 16:00 WIB
    const est2 = calculateEstimatedCompletion(saturday16Wib, 6, operatingHours);
    expect(isWithinOperatingHours(est2, operatingHours)).toBe(true);
    expect(est2.toISOString()).toBe("2026-12-07T01:00:00.000Z"); // Senin 08:00 WIB

    // Skenario 3: Diterima Selasa 10:00 WIB + 48 jam -> Kamis 10:00 WIB (sudah di dalam jam buka)
    const tuesday10Wib = new Date("2026-12-01T03:00:00.000Z");
    const est3 = calculateEstimatedCompletion(tuesday10Wib, 48, operatingHours);
    expect(isWithinOperatingHours(est3, operatingHours)).toBe(true);
    expect(est3.toISOString()).toBe("2026-12-03T03:00:00.000Z");
  });

  it("US-4: Nomor order berurutan unik per tenant — dua tenant memakai nomor urut sama tanpa tabrakan", async () => {
    const resA1 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcAKiloanId, quantity: 2 }],
        },
      })
    );
    expect(resA1.status).toBe(201);
    const ordA1 = (await resA1.json()).order;

    const resB1 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          customerId: customerBId,
          items: [{ serviceId: svcBKiloanId, quantity: 2 }],
        },
      })
    );
    expect(resB1.status).toBe(201);
    const ordB1 = (await resB1.json()).order;

    // Kedua tenant mendapat nomor urut pertama yang SAMA hari ini (ORD-YYYYMMDD-0001) tanpa tabrakan!
    expect(ordA1.orderNumber).toMatch(/^ORD-\d{8}-0001$/);
    expect(ordB1.orderNumber).toBe(ordA1.orderNumber);
    expect(ordA1.tenantId).toBe(tenantAId);
    expect(ordB1.tenantId).toBe(tenantBId);

    // Order kedua Tenant A otomatis naik ke -0002
    const resA2 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcASatuanId, quantity: 1 }],
        },
      })
    );
    expect(resA2.status).toBe(201);
    const ordA2 = (await resA2.json()).order;
    expect(ordA2.orderNumber).toMatch(/^ORD-\d{8}-0002$/);
  });

  it("US-4, US-6, US-7 (Skenario Uang Audit): Order multi-item + diskon % + biaya tambahan + DP -> status berjalan -> ditolak diambil sebelum lunas -> pelunasan QRIS statis -> diambil berhasil", async () => {
    // 1. Biaya tambahan tanpa keterangan ditolak
    const noNoteRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcAKiloanId, quantity: 3 }],
          extraFee: 5000,
        },
      })
    );
    expect(noNoteRes.status).toBe(400);

    // 2. Order multi-item (kiloan + satuan + paket):
    //    3 kg x Rp7.000 = 21.000
    //    1 pcs x Rp25.000 = 25.000
    //    1 paket x Rp32.000 = 32.000
    //    Subtotal = 78.000
    //    Diskon 10% = 7.800
    //    Biaya tambahan = 2.800 ("Hanger + parfum khusus")
    //    Total = 78.000 - 7.800 + 2.800 = 73.000
    //    DP Tunai = 23.000 -> Sisa = 50.000
    const createRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [
            { serviceId: svcAKiloanId, quantity: 3 },
            { serviceId: svcASatuanId, quantity: 1 },
            { serviceId: svcAPaketId, quantity: 1 },
          ],
          discountType: "persen",
          discountValue: 10,
          extraFee: 2800,
          extraFeeNote: "Hanger + parfum khusus",
          paymentMode: "dp",
          initialPaymentAmount: 23000,
          initialPaymentMethod: "tunai",
        },
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const orderId = created.order.id;

    expect(created.order.subtotal).toBe(78000);
    expect(created.order.discount).toBe(7800);
    expect(created.order.extraFee).toBe(2800);
    expect(created.order.total).toBe(73000);
    expect(created.order.remainingBalance).toBe(50000);
    expect(created.items).toHaveLength(3);
    expect(created.payments).toHaveLength(1);
    expect(created.payments[0].paymentType).toBe("dp");
    expect(created.payments[0].method).toBe("tunai");

    // 3. Staf produksi menggerakkan status: diterima -> dicuci -> dikeringkan -> disetrika -> siap_diambil
    for (const nextStatus of ["dicuci", "dikeringkan", "disetrika", "siap_diambil"] as const) {
      const stepRes = await patchOrderStatus(
        makeRequest(`/api/orders/${orderId}/status`, {
          method: "PATCH",
          tenantToken: stafAToken,
          body: { toStatus: nextStatus },
        }),
        { params: Promise.resolve({ id: orderId }) }
      );
      expect(stepRes.status).toBe(200);
      const stepData = await stepRes.json();
      expect(stepData.order.currentStatus).toBe(nextStatus);
      // Pastikan respons untuk staf produksi tetap bebas data keuangan
      expect(stepData.order.total).toBeUndefined();
      expect(stepData.order.remainingBalance).toBeUndefined();
    }

    // 4. Mencoba tandai "sudah_diambil" SEBELUM lunas tanpa konfirmasi eksplisit -> DITOLAK (409)
    const blockedPickup = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: { toStatus: "sudah_diambil" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(blockedPickup.status).toBe(409);
    expect((await blockedPickup.json()).code).toBe("UNPAID_PICKUP_CONFIRMATION_REQUIRED");

    // Staf produksi juga ditolak (403) walau mencoba mengirim flag confirmUnpaidPickup
    const stafBlockedPickup = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: {
          toStatus: "sudah_diambil",
          confirmUnpaidPickup: true,
          reason: "Coba bypass staf",
        },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(stafBlockedPickup.status).toBe(403);

    // 5. Pembayaran melebihi sisa tagihan ditolak (400)
    const overpayRes = await postOrderPayments(
      makeRequest(`/api/orders/${orderId}/payments`, {
        method: "POST",
        tenantToken: kasirAToken,
        body: { amount: 55000, method: "qris_statis", paymentType: "pelunasan" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(overpayRes.status).toBe(400);

    // 6. Pelunasan Rp50.000 via QRIS statis -> sisa = 0 (total - diskon + tambahan - pembayaran = 0)
    const payRes = await postOrderPayments(
      makeRequest(`/api/orders/${orderId}/payments`, {
        method: "POST",
        tenantToken: kasirAToken,
        body: { amount: 50000, method: "qris_statis", paymentType: "pelunasan" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(payRes.status).toBe(201);
    const payData = await payRes.json();
    expect(payData.paidTotal).toBe(73000);
    expect(payData.remainingBalance).toBe(0);
    expect(payData.paymentStatus).toBe("lunas");

    // 7. Setelah lunas, status "sudah_diambil" BERHASIL
    const okPickup = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: { toStatus: "sudah_diambil" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(okPickup.status).toBe(200);

    // 8. Verifikasi detail order: total, snapshot, pembayaran, dan riwayat status lengkap (6 tahap)
    // Ubah harga layanan dulu untuk memastikan snapshot tetap utuh
    await patchServiceById(
      makeRequest(`/api/services/${svcAKiloanId}`, {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { price: 9500 },
      }),
      { params: Promise.resolve({ id: svcAKiloanId }) }
    );

    const detailRes = await getOrderById(
      makeRequest(`/api/orders/${orderId}`, { tenantToken: ownerAToken }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.order.total).toBe(73000);
    expect(detail.order.paidTotal).toBe(73000);
    expect(detail.order.remainingBalance).toBe(0);
    expect(detail.payments).toHaveLength(2);
    expect(detail.history.length).toBeGreaterThanOrEqual(6);
    expect(
      detail.items.find((i: { serviceId: string }) => i.serviceId === svcAKiloanId)
        .unitPriceSnapshot
    ).toBe(7000);

    // Kembalikan harga semula untuk kebersihan data uji berikutnya
    await patchServiceById(
      makeRequest(`/api/services/${svcAKiloanId}`, {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { price: 7000 },
      }),
      { params: Promise.resolve({ id: svcAKiloanId }) }
    );
  });

  it("US-6 & US-7: Penanda terlambat, lewati setrika, mundur status wajib alasan oleh owner, dan konfirmasi eksplisit ambil belum lunas tercatat", async () => {
    // Buat order dengan estimasi selesai manual di masa lalu agar bertanda TERLAMBAT
    const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const createRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcASatuanId, quantity: 1 }],
          estimatedCompletionAt: pastIso,
          paymentMode: "bayar_saat_ambil",
        },
      })
    );
    expect(createRes.status).toBe(201);
    const orderId = (await createRes.json()).order.id;

    // 1. Cek penanda terlambat muncul di daftar order (termasuk untuk staf produksi)
    const lateList = await (
      await getOrders(makeRequest("/api/orders?lateOnly=true", { tenantToken: stafAToken }))
    ).json();
    expect(lateList.orders.some((o: { id: string; isLate: boolean }) => o.id === orderId && o.isLate)).toBe(true);

    // 2. Maju ke dicuci -> dikeringkan -> lewati setrika langsung ke siap_diambil
    await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "dicuci" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "dikeringkan" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );

    // 3. Mundur status oleh kasir -> ditolak 403; oleh owner tanpa alasan -> ditolak 400; oleh owner dengan alasan -> berhasil
    const kasirBack = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: { toStatus: "dicuci", reason: "Perlu cuci ulang" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(kasirBack.status).toBe(403);

    const ownerBackNoReason = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { toStatus: "dicuci" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(ownerBackNoReason.status).toBe(400);

    const ownerBackOk = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { toStatus: "dicuci", reason: "Noda belum hilang, dicuci ulang" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(ownerBackOk.status).toBe(200);
    const backData = await ownerBackOk.json();
    expect(backData.historyEntry.reason).toBe("Noda belum hilang, dicuci ulang");

    // 4. Lanjut ke dikeringkan -> lewati disetrika -> siap_diambil (penanda terlambat hilang saat siap_diambil)
    await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "dikeringkan" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    const skipIronRes = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: stafAToken,
        body: { toStatus: "siap_diambil" },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(skipIronRes.status).toBe(200);
    expect((await skipIronRes.json()).order.isLate).toBe(false);

    // 5. Konfirmasi eksplisit ambil belum lunas oleh kasir -> berhasil & alasan tercatat
    const explicitPickup = await patchOrderStatus(
      makeRequest(`/api/orders/${orderId}/status`, {
        method: "PATCH",
        tenantToken: kasirAToken,
        body: {
          toStatus: "sudah_diambil",
          confirmUnpaidPickup: true,
          reason: "Pelanggan tetap, bayar transfer besok pagi",
        },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(explicitPickup.status).toBe(200);
    const pickupData = await explicitPickup.json();
    expect(pickupData.order.unpaidPickupConfirmed).toBe(true);
    expect(pickupData.order.unpaidPickupReason).toBe(
      "Pelanggan tetap, bayar transfer besok pagi"
    );
  });

  it("Isolasi lintas tenant & peran pada seluruh endpoint baru Sprint 2 (status, pembayaran order, estimasi, filter unpaid)", async () => {
    // 1. Tenant A tidak boleh mengubah status, estimasi, atau mencatat/membaca pembayaran order milik Tenant B
    expect(
      (
        await patchOrderStatus(
          makeRequest(`/api/orders/${orderBId}/status`, {
            method: "PATCH",
            tenantToken: ownerAToken,
            body: { toStatus: "dikeringkan" },
          }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await patchOrderById(
          makeRequest(`/api/orders/${orderBId}`, {
            method: "PATCH",
            tenantToken: ownerAToken,
            body: { estimatedCompletionAt: new Date().toISOString() },
          }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await getOrderPayments(
          makeRequest(`/api/orders/${orderBId}/payments`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await postOrderPayments(
          makeRequest(`/api/orders/${orderBId}/payments`, {
            method: "POST",
            tenantToken: ownerAToken,
            body: { amount: 1000, method: "tunai", paymentType: "dp" },
          }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    // 2. Staf produksi ditolak mengakses filter unpaidOnly & riwayat pembayaran order
    expect(
      (await getOrders(makeRequest("/api/orders?unpaidOnly=true", { tenantToken: stafAToken })))
        .status
    ).toBe(403);

    const [ordA] = await getDb()
      .select()
      .from(orders)
      .where(eq(orders.tenantId, tenantAId))
      .limit(1);

    expect(
      (
        await getOrderPayments(
          makeRequest(`/api/orders/${ordA.id}/payments`, { tenantToken: stafAToken }),
          { params: Promise.resolve({ id: ordA.id }) }
        )
      ).status
    ).toBe(403);

    // 3. Admin platform ditolak mengubah status/pembayaran order tenant & tercatat di audit log
    const adminStatusAttempt = await patchOrderStatus(
      makeRequest(`/api/orders/${ordA.id}/status`, {
        method: "PATCH",
        adminToken: superadminToken,
        body: { toStatus: "dicuci" },
      }),
      { params: Promise.resolve({ id: ordA.id }) }
    );
    expect(adminStatusAttempt.status).toBe(403);

    const adminPayAttempt = await postOrderPayments(
      makeRequest(`/api/orders/${ordA.id}/payments`, {
        method: "POST",
        adminToken: superadminToken,
        body: { amount: 1000, method: "tunai", paymentType: "dp" },
      }),
      { params: Promise.resolve({ id: ordA.id }) }
    );
    expect(adminPayAttempt.status).toBe(403);

    const auditRows = await getDb()
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.action, "blocked_tenant_operational_access"));
    expect(auditRows.length).toBeGreaterThanOrEqual(2);
  });
});
