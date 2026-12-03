import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { resetDatabase } from "@/db/reset";
import { seedDatabase } from "@/db/seed";
import {
  adminAuditLogs,
  customers,
  expenses,
  notificationLogs,
  orders,
  services,
  tenants,
} from "@/db/schema";
import { ADMIN_SESSION_COOKIE, TENANT_SESSION_COOKIE } from "@/lib/auth";
import { getLocalDateIso } from "@/lib/operating-hours";
import { maskCustomerName } from "@/lib/public-tracking";

import { POST as tenantLogin } from "@/app/api/auth/login/route";
import { POST as adminLogin } from "@/app/api/admin/auth/login/route";
import { POST as postOrders } from "@/app/api/orders/route";
import { POST as postOrderPayments } from "@/app/api/orders/[id]/payments/route";
import { PATCH as patchOrderStatus } from "@/app/api/orders/[id]/status/route";
import {
  GET as getWhatsappLogs,
  POST as postWhatsappClick,
} from "@/app/api/orders/[id]/whatsapp-click/route";
import { GET as publicTrackOrder } from "@/app/api/public/track/[token]/route";
import { GET as getExpenses, POST as postExpenses } from "@/app/api/expenses/route";
import {
  GET as getExpenseById,
  PATCH as patchExpenseById,
  DELETE as deleteExpenseById,
} from "@/app/api/expenses/[id]/route";
import { GET as getDailyReport } from "@/app/api/reports/daily/route";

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

describe("Suite Uji Sprint 3 — Nota Digital, Lacak Publik Anti-Enumerasi, WA Satu-Ketuk, & Laporan Harian (US-8, US-9, US-10)", () => {
  let tenantAId: string;
  let tenantBId: string;
  let ownerAToken: string;
  let kasirAToken: string;
  let stafAToken: string;
  let ownerBToken: string;
  let superadminToken: string;

  let svcAKiloanId: string;
  let svcASatuanId: string;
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

  it("US-8: Nota digital & lacak publik cocok persis (lunas vs belum lunas), tanpa login, dan tidak membocorkan nomor WA pelanggan", async () => {
    // 1. Order BELUM LUNAS (DP): 3 kg x Rp7.000 = Rp21.000 + Rp4.000 hanger - Rp2.000 diskon = Rp23.000; DP Rp10.000 -> sisa Rp13.000
    const dpRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcAKiloanId, quantity: 3 }],
          discountType: "nominal",
          discountValue: 2000,
          extraFee: 4000,
          extraFeeNote: "Hanger khusus",
          paymentMode: "dp",
          initialPaymentAmount: 10000,
          initialPaymentMethod: "tunai",
        },
      })
    );
    expect(dpRes.status).toBe(201);
    const dpOrder = (await dpRes.json()).order;

    // 2. Order LUNAS: 1 pcs x Rp25.000 = Rp25.000, lunas transfer -> sisa Rp0
    const paidRes = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: kasirAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcASatuanId, quantity: 1 }],
          paymentMode: "lunas",
          initialPaymentMethod: "transfer",
        },
      })
    );
    expect(paidRes.status).toBe(201);
    const paidOrder = (await paidRes.json()).order;

    // 3. Panggil endpoint publik TANPA cookie/login untuk order belum lunas
    const trackDpRes = await publicTrackOrder(
      makeRequest(`/api/public/track/${dpOrder.publicTrackingToken}`),
      { params: Promise.resolve({ token: dpOrder.publicTrackingToken }) }
    );
    expect(trackDpRes.status).toBe(200);
    const trackDp = await trackDpRes.json();

    expect(trackDp.outlet.businessName).toBe("Laundry Berkah Jaya");
    expect(trackDp.customerNameMasked).toBe("Ibu D***");
    expect(trackDp.order.customerNameMasked).toBe("Ibu D***");
    expect(maskCustomerName("Dewi Lestari")).toBe("D*** L***");
    expect(maskCustomerName("Bapak Anton Wijaya")).toBe("Bapak A*** W***");
    expect(trackDp.order.orderNumber).toBe(dpOrder.orderNumber);
    expect(trackDp.order.subtotal).toBe(21000);
    expect(trackDp.order.discount).toBe(2000);
    expect(trackDp.order.extraFee).toBe(4000);
    expect(trackDp.order.extraFeeNote).toBe("Hanger khusus");
    expect(trackDp.order.total).toBe(23000);
    expect(trackDp.order.paidTotal).toBe(10000);
    expect(trackDp.order.remainingBalance).toBe(13000);
    expect(trackDp.order.paymentStatus).toBe("dp");
    expect(trackDp.items).toHaveLength(1);
    expect(trackDp.items[0].unitPriceSnapshot).toBe(7000);
    expect(trackDp.timeline.length).toBeGreaterThanOrEqual(1);

    // Pastikan TIDAK ada nama utuh pelanggan, nomor WA pelanggan, alamat/catatan pelanggan, atau tenantId di payload publik!
    const serialized = JSON.stringify(trackDp);
    expect(serialized).not.toContain("Dewi");
    expect(serialized).not.toContain("081300001111");
    expect(serialized).not.toContain("6281300001111");
    expect(serialized).not.toContain("Alergi pewangi");
    expect(serialized).not.toContain(tenantAId);

    // 4. Panggil endpoint publik TANPA cookie/login untuk order LUNAS -> sisa = 0
    const trackPaidRes = await publicTrackOrder(
      makeRequest(`/api/public/track/${paidOrder.publicTrackingToken}`),
      { params: Promise.resolve({ token: paidOrder.publicTrackingToken }) }
    );
    expect(trackPaidRes.status).toBe(200);
    const trackPaid = await trackPaidRes.json();
    expect(trackPaid.order.total).toBe(25000);
    expect(trackPaid.order.paidTotal).toBe(25000);
    expect(trackPaid.order.remainingBalance).toBe(0);
    expect(trackPaid.order.paymentStatus).toBe("lunas");
  });

  it("US-8 (Uji Anti-Enumerasi Token): Token palsu, terpotong, berubah 1 karakter, nomor order, & UUID semuanya ditolak 404", async () => {
    const [ordA] = await getDb()
      .select()
      .from(orders)
      .where(eq(orders.tenantId, tenantAId))
      .limit(1);
    const validToken = ordA.publicTrackingToken;

    // Pastikan entropi token = 48 karakter hex acak (192-bit)
    expect(validToken).toMatch(/^[a-f0-9]{48}$/);

    // 1. Token sah -> 200 dan hanya mengembalikan 1 order tersebut
    const okRes = await publicTrackOrder(
      makeRequest(`/api/public/track/${validToken}`),
      { params: Promise.resolve({ token: validToken }) }
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.order.orderNumber).toBe(ordA.orderNumber);
    expect(okBody.orders).toBeUndefined();

    // 2. Ubah 1 karakter terakhir token sah -> 404
    const lastChar = validToken[validToken.length - 1];
    const flippedChar = lastChar === "a" ? "b" : "a";
    const tamperedOneChar = validToken.slice(0, -1) + flippedChar;

    // 3. Kumpulan serangan enumerasi token
    const attackTokens = [
      tamperedOneChar,
      validToken.slice(0, 47), // terpotong 1 karakter
      validToken + "0", // terlalu panjang
      "0".repeat(48), // pola tebakan
      "a".repeat(48),
      ordA.orderNumber, // nomor order tidak bisa dipakai sebagai token
      ordA.id, // internal UUID order tidak bisa dipakai sebagai token
      "ORD-DEMO-001",
    ];

    for (const badToken of attackTokens) {
      const res = await publicTrackOrder(
        makeRequest(`/api/public/track/${encodeURIComponent(badToken)}`),
        { params: Promise.resolve({ token: badToken }) }
      );
      expect(res.status, `Token tidak sah "${badToken}" harus 404`).toBe(404);
      const body = await res.json();
      expect(body.order).toBeUndefined();
      expect(body.orders).toBeUndefined();
    }
  });

  it("US-9: Template WhatsApp satu-ketuk (wa.me) tercatat di notification_logs sebagai klik, bukan kirim otomatis, dengan isolasi peran & tenant", async () => {
    const [ordA] = await getDb()
      .select()
      .from(orders)
      .where(eq(orders.tenantId, tenantAId))
      .limit(1);

    // 1. Klik 3 template (order_diterima, siap_diambil, pengingat_belum_lunas)
    for (const templateType of [
      "order_diterima",
      "siap_diambil",
      "pengingat_belum_lunas",
    ] as const) {
      const res = await postWhatsappClick(
        makeRequest(`/api/orders/${ordA.id}/whatsapp-click`, {
          method: "POST",
          tenantToken: kasirAToken,
          body: { templateType },
        }),
        { params: Promise.resolve({ id: ordA.id }) }
      );
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.channel).toBe("whatsapp_klik");
      expect(data.waMeUrl).toContain("https://wa.me/6281300001111?text=");
      expect(data.message).toContain("Ibu Dewi");
      expect(data.message).toContain(ordA.orderNumber);
      expect(data.message).toContain(`/lacak/${ordA.publicTrackingToken}`);
      expect(data.disclaimer).toContain("bukan status pesan terkirim otomatis");
    }

    // 2. Pastikan 3 baris tercatat di notification_logs untuk tenant A
    const dbLogs = await getDb()
      .select()
      .from(notificationLogs)
      .where(
        and(eq(notificationLogs.tenantId, tenantAId), eq(notificationLogs.orderId, ordA.id))
      );
    expect(dbLogs).toHaveLength(3);
    expect(dbLogs.every((l) => l.channel === "whatsapp_klik")).toBe(true);

    // 3. Staf produksi ditolak (403); Tenant A ke order Tenant B ditolak (404); Admin ditolak (403)
    expect(
      (
        await postWhatsappClick(
          makeRequest(`/api/orders/${ordA.id}/whatsapp-click`, {
            method: "POST",
            tenantToken: stafAToken,
            body: { templateType: "siap_diambil" },
          }),
          { params: Promise.resolve({ id: ordA.id }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postWhatsappClick(
          makeRequest(`/api/orders/${orderBId}/whatsapp-click`, {
            method: "POST",
            tenantToken: kasirAToken,
            body: { templateType: "siap_diambil" },
          }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await getWhatsappLogs(
          makeRequest(`/api/orders/${orderBId}/whatsapp-click`, { tenantToken: kasirAToken }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await postWhatsappClick(
          makeRequest(`/api/orders/${ordA.id}/whatsapp-click`, {
            method: "POST",
            adminToken: superadminToken,
            body: { templateType: "siap_diambil" },
          }),
          { params: Promise.resolve({ id: ordA.id }) }
        )
      ).status
    ).toBe(403);
  });

  it("US-10: Rekonsiliasi laporan harian rupiah-demi-rupiah (per metode bayar, pengeluaran CRUD, angka bersih, piutang) + isolasi peran & tenant", async () => {
    const db = getDb();
    const [tenantARow] = await db.select().from(tenants).where(eq(tenants.id, tenantAId)).limit(1);
    const todayIso = getLocalDateIso(new Date(), tenantARow.operatingHours);

    // Catat baseline laporan hari ini SEBELUM menyisipkan data probe kita
    const beforeReport = await (
      await getDailyReport(
        makeRequest(`/api/reports/daily?date=${todayIso}`, { tenantToken: ownerAToken })
      )
    ).json();

    // Sisipkan data probe yang diketahui persis pada Tenant A:
    // Order 1: Rp35.000 (5 kg x Rp7.000) -> DP Tunai Rp15.000 + Pelunasan QRIS Statis Rp20.000 (Lunas)
    const o1Res = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcAKiloanId, quantity: 5 }],
          paymentMode: "dp",
          initialPaymentAmount: 15000,
          initialPaymentMethod: "tunai",
        },
      })
    );
    expect(o1Res.status).toBe(201);
    const o1 = (await o1Res.json()).order;

    const p1Res = await postOrderPayments(
      makeRequest(`/api/orders/${o1.id}/payments`, {
        method: "POST",
        tenantToken: ownerAToken,
        body: { amount: 20000, method: "qris_statis", paymentType: "pelunasan" },
      }),
      { params: Promise.resolve({ id: o1.id }) }
    );
    expect(p1Res.status).toBe(201);

    // Order 2: Rp50.000 (2 pcs x Rp25.000) -> DP Transfer Rp30.000 -> Sisa piutang +Rp20.000
    const o2Res = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: svcASatuanId, quantity: 2 }],
          paymentMode: "dp",
          initialPaymentAmount: 30000,
          initialPaymentMethod: "transfer",
        },
      })
    );
    expect(o2Res.status).toBe(201);
    const o2 = (await o2Res.json()).order;

    // Order 1 maju ke siap_diambil lalu sudah_diambil hari ini -> menaikkan readyTodayCount (+1) & completedOrdersCount (+1)
    for (const st of ["dicuci", "dikeringkan", "siap_diambil", "sudah_diambil"] as const) {
      await patchOrderStatus(
        makeRequest(`/api/orders/${o1.id}/status`, {
          method: "PATCH",
          tenantToken: ownerAToken,
          body: { toStatus: st },
        }),
        { params: Promise.resolve({ id: o1.id }) }
      );
    }

    // Order 2 maju hanya sampai siap_diambil (belum diambil) -> hanya menaikkan readyTodayCount (+1 lagi, total +2)
    for (const st of ["dicuci", "dikeringkan", "siap_diambil"] as const) {
      await patchOrderStatus(
        makeRequest(`/api/orders/${o2.id}/status`, {
          method: "PATCH",
          tenantToken: ownerAToken,
          body: { toStatus: st },
        }),
        { params: Promise.resolve({ id: o2.id }) }
      );
    }

    // CRUD Pengeluaran Harian Tenant A:
    // + Rp25.000 (Deterjen)
    // + Rp10.000 (Plastik) -> diubah menjadi Rp18.000
    // + Rp99.000 (Salah Input) -> dihapus
    // Net tambahan pengeluaran = 25.000 + 18.000 = Rp43.000
    const exp1Res = await postExpenses(
      makeRequest("/api/expenses", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          expenseDate: todayIso,
          category: "Deterjen",
          description: "Isi ulang 2 jerigen",
          amount: 25000,
        },
      })
    );
    expect(exp1Res.status).toBe(201);

    const exp2Res = await postExpenses(
      makeRequest("/api/expenses", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          expenseDate: todayIso,
          category: "Plastik",
          description: "Plastik packing",
          amount: 10000,
        },
      })
    );
    const exp2Id = (await exp2Res.json()).expense.id;

    const patchExp2 = await patchExpenseById(
      makeRequest(`/api/expenses/${exp2Id}`, {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { amount: 18000 },
      }),
      { params: Promise.resolve({ id: exp2Id }) }
    );
    expect(patchExp2.status).toBe(200);

    const expDummyRes = await postExpenses(
      makeRequest("/api/expenses", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          expenseDate: todayIso,
          category: "Salah Input",
          amount: 99000,
        },
      })
    );
    const expDummyId = (await expDummyRes.json()).expense.id;

    const delDummy = await deleteExpenseById(
      makeRequest(`/api/expenses/${expDummyId}`, {
        method: "DELETE",
        tenantToken: ownerAToken,
      }),
      { params: Promise.resolve({ id: expDummyId }) }
    );
    expect(delDummy.status).toBe(200);

    // Sisipkan pembayaran & pengeluaran besar di Tenant B pada tanggal yang SAMA (tidak boleh bocor ke Tenant A!)
    await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          customerId: customerBId,
          items: [{ serviceId: svcBKiloanId, quantity: 10 }],
          paymentMode: "lunas",
          initialPaymentMethod: "tunai",
        },
      })
    );
    const expBRes = await postExpenses(
      makeRequest("/api/expenses", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          expenseDate: todayIso,
          category: "Sewa Ruko Tenant B",
          amount: 500000,
        },
      })
    );
    const expBId = (await expBRes.json()).expense.id;

    // Verifikasi rekonsiliasi rupiah demi rupiah di Laporan Harian Owner A
    const afterReportRes = await getDailyReport(
      makeRequest(`/api/reports/daily?date=${todayIso}`, { tenantToken: ownerAToken })
    );
    expect(afterReportRes.status).toBe(200);
    const after = await afterReportRes.json();

    expect(after.scope).toBe("full_financial");
    expect(after.paymentsByMethod.tunai - beforeReport.paymentsByMethod.tunai).toBe(15000);
    expect(after.paymentsByMethod.transfer - beforeReport.paymentsByMethod.transfer).toBe(30000);
    expect(after.paymentsByMethod.qris_statis - beforeReport.paymentsByMethod.qris_statis).toBe(
      20000
    );
    expect(after.omzet - beforeReport.omzet).toBe(65000);
    expect(after.omzet).toBe(
      after.paymentsByMethod.tunai +
        after.paymentsByMethod.transfer +
        after.paymentsByMethod.qris_statis
    );
    expect(after.totalExpenses - beforeReport.totalExpenses).toBe(43000);
    expect(after.netAmount).toBe(after.omzet - after.totalExpenses);
    expect(after.ordersCreatedCount - beforeReport.ordersCreatedCount).toBe(2);
    expect(after.readyTodayCount - beforeReport.readyTodayCount).toBe(2);
    expect(after.completedOrdersCount - beforeReport.completedOrdersCount).toBe(1);
    expect(after.totalUnpaid - beforeReport.totalUnpaid).toBe(20000);

    // Pastikan GET /api/expenses?date=YYYY-MM-DD juga cocok persis
    const expListData = await (
      await getExpenses(
        makeRequest(`/api/expenses?date=${todayIso}`, { tenantToken: ownerAToken })
      )
    ).json();
    expect(expListData.totalAmount).toBe(after.totalExpenses);
    expect(
      expListData.expenses.every((e: { tenantId: string }) => e.tenantId === tenantAId)
    ).toBe(true);

    // Isolasi lintas tenant & peran pada pengeluaran & laporan
    expect(
      (
        await getExpenseById(
          makeRequest(`/api/expenses/${expBId}`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: expBId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await patchExpenseById(
          makeRequest(`/api/expenses/${expBId}`, {
            method: "PATCH",
            tenantToken: ownerAToken,
            body: { amount: 1 },
          }),
          { params: Promise.resolve({ id: expBId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteExpenseById(
          makeRequest(`/api/expenses/${expBId}`, {
            method: "DELETE",
            tenantToken: ownerAToken,
          }),
          { params: Promise.resolve({ id: expBId }) }
        )
      ).status
    ).toBe(404);

    // Kasir ditolak di pengeluaran (403) dan hanya mendapat ringkasan jumlah order di laporan
    expect(
      (await getExpenses(makeRequest("/api/expenses", { tenantToken: kasirAToken }))).status
    ).toBe(403);
    const kasirReport = await (
      await getDailyReport(
        makeRequest(`/api/reports/daily?date=${todayIso}`, { tenantToken: kasirAToken })
      )
    ).json();
    expect(kasirReport.scope).toBe("order_summary_only");
    expect(kasirReport.omzet).toBeUndefined();
    expect(kasirReport.totalExpenses).toBeUndefined();
    expect(kasirReport.netAmount).toBeUndefined();

    // Staf produksi ditolak (403) di laporan & pengeluaran
    expect(
      (await getDailyReport(makeRequest("/api/reports/daily", { tenantToken: stafAToken }))).status
    ).toBe(403);
    expect(
      (await getExpenses(makeRequest("/api/expenses", { tenantToken: stafAToken }))).status
    ).toBe(403);

    // Admin platform ditolak (403) di laporan & pengeluaran serta tercatat di audit log
    expect(
      (await getDailyReport(makeRequest("/api/reports/daily", { adminToken: superadminToken })))
        .status
    ).toBe(403);
    const blockedCount = await db
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.action, "blocked_tenant_operational_access"));
    expect(blockedCount.length).toBeGreaterThanOrEqual(2);

    // Pastikan pengeluaran Tenant B tetap utuh Rp500.000
    const [expBCheck] = await db.select().from(expenses).where(eq(expenses.id, expBId)).limit(1);
    expect(expBCheck.amount).toBe(500000);
  });
});
