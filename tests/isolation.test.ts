import crypto from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, getDb, queryRawSql } from "@/db";
import { resetDatabase } from "@/db/reset";
import { seedDatabase } from "@/db/seed";
import {
  adminAuditLogs,
  authSessions,
  customers,
  orders,
  platformAdmins,
  services,
  users,
} from "@/db/schema";
import {
  ADMIN_SESSION_COOKIE,
  createTenantSessionRecord,
  TENANT_SESSION_COOKIE,
} from "@/lib/auth";
import { createTenantScope } from "@/lib/tenant-scope";

// Route handlers yang diuji langsung secara end-to-end
import { POST as tenantLogin } from "@/app/api/auth/login/route";
import { POST as tenantLogout } from "@/app/api/auth/logout/route";
import { GET as tenantMe } from "@/app/api/auth/me/route";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/tenant/profile/route";
import { GET as getServices, POST as postServices } from "@/app/api/services/route";
import {
  GET as getServiceById,
  PATCH as patchServiceById,
  DELETE as deleteServiceById,
} from "@/app/api/services/[id]/route";
import { GET as getCustomers, POST as postCustomers } from "@/app/api/customers/route";
import {
  GET as getCustomerById,
  PATCH as patchCustomerById,
  DELETE as deleteCustomerById,
} from "@/app/api/customers/[id]/route";
import { GET as getOrders, POST as postOrders } from "@/app/api/orders/route";
import { GET as getOrderById } from "@/app/api/orders/[id]/route";
import { POST as postOrderItems } from "@/app/api/orders/[id]/items/route";
import { POST as postOfflineSync } from "@/app/api/sync/offline/route";
import { GET as getPayments, POST as postPayments } from "@/app/api/payments/route";
import { GET as getExpenses, POST as postExpenses } from "@/app/api/expenses/route";
import { GET as getDailyReport } from "@/app/api/reports/daily/route";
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
  if (options?.tenantToken) {
    cookies.push(`${TENANT_SESSION_COOKIE}=${options.tenantToken}`);
  }
  if (options?.adminToken) {
    cookies.push(`${ADMIN_SESSION_COOKIE}=${options.adminToken}`);
  }
  if (cookies.length > 0) {
    headers.set("cookie", cookies.join("; "));
  }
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
  const data = await res.json();
  return data.sessionToken;
}

async function loginAdmin(email: string, password: string): Promise<string> {
  const res = await adminLogin(
    makeRequest("/api/admin/auth/login", { method: "POST", body: { email, password } })
  );
  expect(res.status).toBe(200);
  const data = await res.json();
  return data.sessionToken;
}

describe("Suite Uji Isolasi Dua Tenant & Keamanan Peran (Sprint 1)", () => {
  let tenantAId: string;
  let tenantBId: string;
  let ownerAToken: string;
  let stafAToken: string;
  let ownerBToken: string;
  let superadminToken: string;

  let serviceAId: string;
  let serviceBId: string;
  let customerAId: string;
  let customerBId: string;
  let orderAId: string;
  let orderBId: string;

  beforeAll(async () => {
    await resetDatabase();
    const seeded = await seedDatabase();
    tenantAId = seeded.tenantA.id;
    tenantBId = seeded.tenantB.id;

    ownerAToken = await loginTenant("081211112222", "OwnerA123!");
    stafAToken = await loginTenant("081211114444", "StafA123!");
    ownerBToken = await loginTenant("081299998888", "OwnerB123!");
    superadminToken = await loginAdmin("superadmin@malldigital.id", "Admin123!");

    const db = getDb();
    const [svcA] = await db.select().from(services).where(eq(services.tenantId, tenantAId)).limit(1);
    const [svcB] = await db.select().from(services).where(eq(services.tenantId, tenantBId)).limit(1);
    const [custA] = await db.select().from(customers).where(eq(customers.tenantId, tenantAId)).limit(1);
    const [custB] = await db.select().from(customers).where(eq(customers.tenantId, tenantBId)).limit(1);
    const [ordA] = await db.select().from(orders).where(eq(orders.tenantId, tenantAId)).limit(1);
    const [ordB] = await db.select().from(orders).where(eq(orders.tenantId, tenantBId)).limit(1);

    serviceAId = svcA.id;
    serviceBId = svcB.id;
    customerAId = custA.id;
    customerBId = custB.id;
    orderAId = ordA.id;
    orderBId = ordB.id;
  });

  afterAll(async () => {
    await closeDb();
  });

  it("A1: 13 tabel PRD + 4 tabel Addendum ada dengan kolom tenant_id NOT NULL dan terindeks", async () => {
    const expectedTables = [
      "tenants",
      "users",
      "roles",
      "customers",
      "services",
      "orders",
      "order_sequences",
      "order_items",
      "order_status_history",
      "payments",
      "expenses",
      "subscriptions",
      "invoices",
      "notification_logs",
      "tenant_modules",
      "usage_counters",
      "plan_changes",
      "admin_audit_logs",
    ];

    const tableRows = await queryRawSql<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const existing = new Set(tableRows.map((r) => r.table_name));
    for (const tbl of expectedTables) {
      expect(existing.has(tbl), `Tabel ${tbl} harus ada`).toBe(true);
    }

    const businessTables = [
      "users",
      "customers",
      "services",
      "orders",
      "order_sequences",
      "order_items",
      "order_status_history",
      "payments",
      "expenses",
      "subscriptions",
      "invoices",
      "notification_logs",
      "tenant_modules",
      "usage_counters",
      "plan_changes",
    ];

    for (const tbl of businessTables) {
      const colRows = await queryRawSql<{ is_nullable: string }>(
        `SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'tenant_id'`,
        [tbl]
      );
      expect(colRows.length, `Kolom tenant_id harus ada di ${tbl}`).toBe(1);
      expect(colRows[0].is_nullable, `tenant_id di ${tbl} harus NOT NULL`).toBe("NO");

      const idxRows = await queryRawSql<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1 AND indexdef LIKE '%tenant_id%'`,
        [tbl]
      );
      expect(idxRows.length, `tenant_id di ${tbl} harus terindeks`).toBeGreaterThan(0);
    }
  });

  it("A1: Database menolak pelanggaran unik gabungan, relasi FK lintas tenant, dan aktivasi modul 'segera'", async () => {
    // 1. Duplikasi (tenant_id, whatsapp_normalized) di customers ditolak DB
    await expect(
      queryRawSql(
        `INSERT INTO customers (tenant_id, name, whatsapp, whatsapp_normalized) VALUES ($1, 'Duplikat', '081300001111', '6281300001111')`,
        [tenantAId]
      )
    ).rejects.toThrow();

    // 2. Duplikasi (tenant_id, order_number) di orders ditolak DB
    const [ownerA] = await getDb().select().from(users).where(eq(users.tenantId, tenantAId)).limit(1);
    await expect(
      queryRawSql(
        `INSERT INTO orders (tenant_id, order_number, customer_id, public_tracking_token, client_uuid, created_by)
         VALUES ($1, 'ORD-DEMO-001', $2, $3, $4, $5)`,
        [tenantAId, customerAId, crypto.randomBytes(16).toString("hex"), crypto.randomUUID(), ownerA.id]
      )
    ).rejects.toThrow();

    // 3. Relasi lintas tenant (order_items dengan tenant A merujuk order_id milik tenant B) ditolak composite FK DB
    await expect(
      queryRawSql(
        `INSERT INTO order_items (tenant_id, order_id, service_id, service_name_snapshot, service_type_snapshot, unit_snapshot, unit_price_snapshot, quantity, subtotal)
         VALUES ($1, $2, $3, 'Hack', 'kiloan', 'kg', 1000, 1.00, 1000)`,
        [tenantAId, orderBId, serviceAId]
      )
    ).rejects.toThrow();

    // 4. Aktivasi modul kelontong / bucket ditolak CHECK constraint DB
    await expect(
      queryRawSql(
        `UPDATE tenant_modules SET is_active = true WHERE tenant_id = $1 AND module = 'kelontong'`,
        [tenantAId]
      )
    ).rejects.toThrow();
  });

  it("A3: Scope ORM per tenant tidak dapat dimatikan atau ditimpa dari kode fitur", async () => {
    const [ownerA] = await getDb().select().from(users).where(eq(users.tenantId, tenantAId)).limit(1);
    const scopeA = createTenantScope({ tenantId: tenantAId, userId: ownerA.id });

    expect(Object.isFrozen(scopeA)).toBe(true);

    // Mencoba menyisipkan layanan dengan tenantId milik Tenant B -> tetap dipaksa masuk ke Tenant A
    const inserted = await scopeA.insert(services, {
      tenantId: tenantBId,
      name: "Uji Paksa Tenant Scope",
      type: "satuan",
      price: 15000,
      unit: "pcs",
      standardDurationHours: 24,
      isActive: true,
    } as never);

    expect(inserted.tenantId).toBe(tenantAId);
    expect(inserted.tenantId).not.toBe(tenantBId);

    // Bersihkan layanan uji
    await scopeA.deleteById(services, inserted.id);
  });

  it("A3: Semua endpoint menolak parameter tenant_id yang dikirim dari klien (query/body)", async () => {
    const r1 = await getServices(
      makeRequest(`/api/services?tenant_id=${tenantBId}`, { tenantToken: ownerAToken })
    );
    expect(r1.status).toBe(400);

    const r2 = await postServices(
      makeRequest("/api/services", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          tenant_id: tenantBId,
          name: "Serangan Body Tenant",
          type: "satuan",
          price: 10000,
          unit: "pcs",
          standardDurationHours: 24,
        },
      })
    );
    expect(r2.status).toBe(400);

    const r3 = await getCustomers(
      makeRequest(`/api/customers?tenantId=${tenantBId}`, { tenantToken: ownerAToken })
    );
    expect(r3.status).toBe(400);

    const r4 = await postCustomers(
      makeRequest("/api/customers", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          tenant_id: tenantBId,
          name: "Pelanggan Palsu",
          whatsapp: "081999998888",
        },
      })
    );
    expect(r4.status).toBe(400);

    const r5 = await patchProfile(
      makeRequest("/api/tenant/profile", {
        method: "PATCH",
        tenantToken: ownerAToken,
        body: { tenantId: tenantBId, city: "Malang" },
      })
    );
    expect(r5.status).toBe(400);
  });

  it("A3: Tenant A tidak bisa membaca, mengubah, atau menghapus data Tenant B lewat manipulasi ID", async () => {
    // Serangan ganti-ID di endpoint layanan
    expect(
      (
        await getServiceById(
          makeRequest(`/api/services/${serviceBId}`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: serviceBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await patchServiceById(
          makeRequest(`/api/services/${serviceBId}`, {
            method: "PATCH",
            tenantToken: ownerAToken,
            body: { price: 1 },
          }),
          { params: Promise.resolve({ id: serviceBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await deleteServiceById(
          makeRequest(`/api/services/${serviceBId}`, {
            method: "DELETE",
            tenantToken: ownerAToken,
          }),
          { params: Promise.resolve({ id: serviceBId }) }
        )
      ).status
    ).toBe(404);

    // Serangan ganti-ID di endpoint pelanggan
    expect(
      (
        await getCustomerById(
          makeRequest(`/api/customers/${customerBId}`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: customerBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await patchCustomerById(
          makeRequest(`/api/customers/${customerBId}`, {
            method: "PATCH",
            tenantToken: ownerAToken,
            body: { name: "Diubah Tenant A" },
          }),
          { params: Promise.resolve({ id: customerBId }) }
        )
      ).status
    ).toBe(404);

    expect(
      (
        await deleteCustomerById(
          makeRequest(`/api/customers/${customerBId}`, {
            method: "DELETE",
            tenantToken: ownerAToken,
          }),
          { params: Promise.resolve({ id: customerBId }) }
        )
      ).status
    ).toBe(404);

    // Serangan ganti-ID di endpoint order
    expect(
      (
        await getOrderById(
          makeRequest(`/api/orders/${orderBId}`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: orderBId }) }
        )
      ).status
    ).toBe(404);

    // Pastikan data Tenant B tetap utuh
    const verifyB = await getServiceById(
      makeRequest(`/api/services/${serviceBId}`, { tenantToken: ownerBToken }),
      { params: Promise.resolve({ id: serviceBId }) }
    );
    expect(verifyB.status).toBe(200);
    const verifyBData = await verifyB.json();
    expect(verifyBData.service.price).toBe(12000);
  });

  it("A3: Daftar, pencarian, filter, dan pagination tidak pernah membocorkan data tenant lain", async () => {
    const custRes = await getCustomers(
      makeRequest("/api/customers?q=Dewi&limit=50&offset=0", { tenantToken: ownerAToken })
    );
    expect(custRes.status).toBe(200);
    const custData = await custRes.json();
    expect(custData.customers.length).toBeGreaterThan(0);
    for (const c of custData.customers) {
      expect(c.tenantId).toBe(tenantAId);
    }

    const svcRes = await getServices(
      makeRequest("/api/services?q=Cuci&includeInactive=true&limit=50&offset=0", {
        tenantToken: ownerAToken,
      })
    );
    expect(svcRes.status).toBe(200);
    const svcData = await svcRes.json();
    expect(svcData.services.length).toBeGreaterThan(0);
    for (const s of svcData.services) {
      expect(s.tenantId).toBe(tenantAId);
    }

    const ordRes = await getOrders(makeRequest("/api/orders", { tenantToken: ownerAToken }));
    expect(ordRes.status).toBe(200);
    const ordData = await ordRes.json();
    for (const o of ordData.orders) {
      expect(o.tenantId).toBe(tenantAId);
    }
  });

  it("A3: Relasi lintas tenant ditolak di endpoint order, order_items, dan payments", async () => {
    // Membuat order di Tenant A memakai customerId milik Tenant B
    const r1 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          customerId: customerBId,
          items: [{ serviceId: serviceAId, quantity: 2 }],
        },
      })
    );
    expect(r1.status).toBe(404);

    // Membuat order di Tenant A memakai serviceId milik Tenant B
    const r2 = await postOrders(
      makeRequest("/api/orders", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          customerId: customerAId,
          items: [{ serviceId: serviceBId, quantity: 2 }],
        },
      })
    );
    expect(r2.status).toBe(404);

    // Menambah order_items ke orderId milik Tenant B dari sesi Tenant A
    const r3 = await postOrderItems(
      makeRequest(`/api/orders/${orderBId}/items`, {
        method: "POST",
        tenantToken: ownerAToken,
        body: { serviceId: serviceAId, quantity: 2 },
      }),
      { params: Promise.resolve({ id: orderBId }) }
    );
    expect(r3.status).toBe(404);

    // Mencatat pembayaran ke orderId milik Tenant B dari sesi Tenant A
    const r4 = await postPayments(
      makeRequest("/api/payments", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          orderId: orderBId,
          amount: 10000,
          method: "tunai",
          paymentType: "dp",
        },
      })
    );
    expect(r4.status).toBe(404);
  });

  it("A3 & Offline: Antrean offline Tenant A tidak bisa menulis ke Tenant B walau client_uuid bertabrakan", async () => {
    const sharedClientUuid = crypto.randomUUID();

    // 1. Tenant A sync order offline dengan sharedClientUuid
    const syncA1 = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                clientUuid: sharedClientUuid,
                customerId: customerAId,
                items: [{ serviceId: serviceAId, quantity: 2 }],
              },
            },
          ],
        },
      })
    );
    expect(syncA1.status).toBe(200);
    const dataA1 = await syncA1.json();
    expect(dataA1.results[0].status).toBe("created");
    expect(dataA1.results[0].tenantId).toBe(tenantAId);

    // 2. Replay client_uuid yang sama oleh Tenant A -> idempotent, tidak menggandakan order
    const syncA2 = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                clientUuid: sharedClientUuid,
                customerId: customerAId,
                items: [{ serviceId: serviceAId, quantity: 2 }],
              },
            },
          ],
        },
      })
    );
    const dataA2 = await syncA2.json();
    expect(dataA2.results[0].status).toBe("idempotent_replay");
    expect(dataA2.results[0].orderId).toBe(dataA1.results[0].orderId);

    // 3. Tenant B mengirim client_uuid YANG SAMA PERSIS -> tetap terisolasi hanya di Tenant B
    const syncB = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: ownerBToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                clientUuid: sharedClientUuid,
                customerId: customerBId,
                items: [{ serviceId: serviceBId, quantity: 2 }],
              },
            },
          ],
        },
      })
    );
    const dataB = await syncB.json();
    expect(dataB.results[0].status).toBe("created");
    expect(dataB.results[0].tenantId).toBe(tenantBId);
    expect(dataB.results[0].orderId).not.toBe(dataA1.results[0].orderId);

    // 4. Antrean offline Tenant A yang membawa ID pelanggan/layanan milik Tenant B -> ditolak
    const syncCross = await postOfflineSync(
      makeRequest("/api/sync/offline", {
        method: "POST",
        tenantToken: ownerAToken,
        body: {
          operations: [
            {
              type: "create_order",
              payload: {
                clientUuid: crypto.randomUUID(),
                customerId: customerBId,
                items: [{ serviceId: serviceBId, quantity: 2 }],
              },
            },
          ],
        },
      })
    );
    const crossData = await syncCross.json();
    expect(crossData.results[0].status).toBe("rejected");
  });

  it("A2 & US-2: Staf produksi ditolak (403) di endpoint keuangan, pembayaran, pengeluaran, laporan, dan pengaturan harga", async () => {
    expect(
      (await getPayments(makeRequest("/api/payments", { tenantToken: stafAToken }))).status
    ).toBe(403);

    expect(
      (
        await postPayments(
          makeRequest("/api/payments", {
            method: "POST",
            tenantToken: stafAToken,
            body: { orderId: orderAId, amount: 5000, method: "tunai", paymentType: "dp" },
          })
        )
      ).status
    ).toBe(403);

    expect(
      (await getExpenses(makeRequest("/api/expenses", { tenantToken: stafAToken }))).status
    ).toBe(403);

    expect(
      (
        await postExpenses(
          makeRequest("/api/expenses", {
            method: "POST",
            tenantToken: stafAToken,
            body: { expenseDate: "2026-12-03", category: "Sabun", amount: 10000 },
          })
        )
      ).status
    ).toBe(403);

    expect(
      (await getDailyReport(makeRequest("/api/reports/daily", { tenantToken: stafAToken }))).status
    ).toBe(403);

    expect(
      (await getServices(makeRequest("/api/services", { tenantToken: stafAToken }))).status
    ).toBe(403);

    expect(
      (
        await patchServiceById(
          makeRequest(`/api/services/${serviceAId}`, {
            method: "PATCH",
            tenantToken: stafAToken,
            body: { price: 99999 },
          }),
          { params: Promise.resolve({ id: serviceAId }) }
        )
      ).status
    ).toBe(403);

    // Saat staf produksi membaca daftar order, nominal keuangan TIDAK pernah ikut terkirim
    const ordRes = await getOrders(makeRequest("/api/orders", { tenantToken: stafAToken }));
    expect(ordRes.status).toBe(200);
    const ordData = await ordRes.json();
    expect(ordData.orders.length).toBeGreaterThan(0);
    expect(ordData.orders[0].total).toBeUndefined();
    expect(ordData.orders[0].remainingBalance).toBeUndefined();
    expect(ordData.orders[0].subtotal).toBeUndefined();
  });

  it("A2 & A6: Akun tenant ditolak di permukaan Admin, dan Admin ditolak mengakses data operasional tenant serta tercatat di audit log", async () => {
    // Owner tidak bisa mengakses permukaan Admin Platform
    expect(
      (await adminListTenants(makeRequest("/api/admin/tenants", { tenantToken: ownerAToken })))
        .status
    ).toBe(403);

    expect(
      (
        await adminTenantDetail(
          makeRequest(`/api/admin/tenants/${tenantAId}`, { tenantToken: ownerAToken }),
          { params: Promise.resolve({ id: tenantAId }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await adminCreateTenant(
          makeRequest("/api/admin/tenants", {
            method: "POST",
            tenantToken: ownerAToken,
            body: {},
          })
        )
      ).status
    ).toBe(403);

    // Superadmin tidak bisa mengakses/mengubah data operasional tenant (layanan, pelanggan, order, pembayaran, pengeluaran)
    const opEndpoints = [
      await getServices(makeRequest("/api/services", { adminToken: superadminToken })),
      await getCustomers(makeRequest("/api/customers", { adminToken: superadminToken })),
      await getOrders(makeRequest("/api/orders", { adminToken: superadminToken })),
      await getPayments(makeRequest("/api/payments", { adminToken: superadminToken })),
      await getExpenses(makeRequest("/api/expenses", { adminToken: superadminToken })),
      await getProfile(makeRequest("/api/tenant/profile", { adminToken: superadminToken })),
    ];
    for (const res of opEndpoints) {
      expect(res.status).toBe(403);
    }

    // Upaya akses operasional yang ditolak harus tercatat di admin_audit_logs
    const blockedLogs = await getDb()
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.action, "blocked_tenant_operational_access"));
    expect(blockedLogs.length).toBeGreaterThanOrEqual(opEndpoints.length);
  });

  it("A2: Kata sandi tersimpan sebagai hash, dan logout serta sesi kedaluwarsa benar-benar mencabut akses", async () => {
    const db = getDb();
    const allUsers = await db.select().from(users);
    for (const u of allUsers) {
      expect(u.passwordHash.startsWith("scrypt$")).toBe(true);
      expect(u.passwordHash).not.toContain("OwnerA123!");
      expect(u.passwordHash).not.toContain("OwnerB123!");
    }

    const allAdmins = await db.select().from(platformAdmins);
    for (const a of allAdmins) {
      expect(a.passwordHash.startsWith("scrypt$")).toBe(true);
      expect(a.passwordHash).not.toContain("Admin123!");
    }

    // Login baru -> cek /api/auth/me -> logout -> cek lagi harus 401
    const tempToken = await loginTenant("081211113333", "KasirA123!");
    expect(
      (await tenantMe(makeRequest("/api/auth/me", { tenantToken: tempToken }))).status
    ).toBe(200);

    const logoutRes = await tenantLogout(
      makeRequest("/api/auth/logout", { method: "POST", tenantToken: tempToken })
    );
    expect(logoutRes.status).toBe(200);

    expect(
      (await tenantMe(makeRequest("/api/auth/me", { tenantToken: tempToken }))).status
    ).toBe(401);

    // Sesi kedaluwarsa harus ditolak 401
    const [ownerA] = await db.select().from(users).where(eq(users.tenantId, tenantAId)).limit(1);
    const expired = await createTenantSessionRecord({
      userId: ownerA.id,
      tenantId: tenantAId,
      ttlHours: -1,
    });
    expect(
      (await tenantMe(makeRequest("/api/auth/me", { tenantToken: expired.token }))).status
    ).toBe(401);

    // Verifikasi jumlah sesi tetap bersih
    const activeSessions = await db.select().from(authSessions);
    expect(activeSessions.length).toBeGreaterThan(0);
  });
});
