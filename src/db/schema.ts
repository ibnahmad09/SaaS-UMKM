import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  date,
  jsonb,
  varchar,
  unique,
  index,
} from "drizzle-orm/pg-core";

export type TenantRoleName = "owner" | "kasir" | "staf_produksi";
export type RoleName = TenantRoleName | "admin_platform";
export type PlatformRoleName = "superadmin" | "support";
export type PlanName = "gratis" | "dasar" | "tumbuh" | "pro";
export type TenantStatus = "aktif" | "trial" | "suspend";
export type ServiceType = "kiloan" | "satuan" | "paket";
export type OrderStatus =
  | "diterima"
  | "dicuci"
  | "dikeringkan"
  | "disetrika"
  | "siap_diambil"
  | "sudah_diambil"
  | "dibatalkan";
export type PaymentMethod = "tunai" | "transfer" | "qris_statis";
export type PaymentType = "dp" | "pelunasan" | "penuh";
export type DiscountType = "nominal" | "persen";
export type OrderPaymentMode = "dp" | "lunas" | "bayar_saat_ambil";
export type ModuleName = "laundry" | "kelontong" | "bucket";

export interface OperatingHours {
  open: string;
  close: string;
  days: string[];
  timezoneOffsetMinutes?: number;
}

// 1. roles (referensi global)
export const roles = pgTable("roles", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").$type<RoleName>().notNull().unique(),
  description: text("description").notNull(),
  permissions: jsonb("permissions").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// 2. tenants
export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessName: text("business_name").notNull(),
    ownerName: text("owner_name").notNull(),
    businessWhatsapp: text("business_whatsapp").notNull(),
    businessWhatsappNormalized: text("business_whatsapp_normalized").notNull().unique(),
    city: text("city").notNull().default(""),
    address: text("address").notNull().default(""),
    operatingHours: jsonb("operating_hours")
      .$type<OperatingHours>()
      .notNull()
      .default({
        open: "08:00",
        close: "20:00",
        days: ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu"],
      }),
    qrisStaticText: text("qris_static_text"),
    subscriptionStatus: text("subscription_status").notNull().default("trial"),
    plan: text("plan").$type<PlanName>().notNull().default("tumbuh"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    pilotFlag: boolean("pilot_flag").notNull().default(false),
    status: text("status").$type<TenantStatus>().notNull().default("trial"),
    suspendedReason: text("suspended_reason"),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_tenants_status").on(table.status),
    index("idx_tenants_plan").on(table.plan),
  ]
);

// 3. users (pengguna tenant — tenant_id WAJIB NOT NULL)
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    loginIdentifier: text("login_identifier").notNull().unique(),
    whatsapp: text("whatsapp"),
    email: text("email"),
    passwordHash: text("password_hash").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_users_tenant_id").on(table.tenantId),
    unique("uq_users_tenant_id_id").on(table.tenantId, table.id),
    unique("uq_users_tenant_login").on(table.tenantId, table.loginIdentifier),
  ]
);

// 4. platform_admins (akun platform terpisah total dari tenant)
export const platformAdmins = pgTable("platform_admins", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  roleId: uuid("role_id")
    .notNull()
    .references(() => roles.id),
  platformRole: text("platform_role").$type<PlatformRoleName>().notNull().default("superadmin"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 5. auth_sessions (sesi server-side yang bisa dicabut)
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    sessionType: text("session_type").$type<"tenant" | "platform_admin">().notNull(),
    userId: uuid("user_id"),
    tenantId: uuid("tenant_id"),
    platformAdminId: uuid("platform_admin_id").references(() => platformAdmins.id, {
      onDelete: "cascade",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_auth_sessions_tenant_id").on(table.tenantId),
    index("idx_auth_sessions_expires_at").on(table.expiresAt),
  ]
);

// 6. customers
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    whatsapp: text("whatsapp").notNull(),
    whatsappNormalized: text("whatsapp_normalized").notNull(),
    shortAddress: text("short_address"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_customers_tenant_id").on(table.tenantId),
    unique("uq_customers_tenant_whatsapp").on(table.tenantId, table.whatsappNormalized),
    unique("uq_customers_tenant_id_id").on(table.tenantId, table.id),
  ]
);

// 7. services
export const services = pgTable(
  "services",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").$type<ServiceType>().notNull(),
    price: integer("price").notNull(),
    unit: text("unit").notNull(),
    minWeightKg: numeric("min_weight_kg", { precision: 8, scale: 2 }),
    packageContents: text("package_contents"),
    standardDurationHours: integer("standard_duration_hours").notNull().default(24),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_services_tenant_id").on(table.tenantId),
    unique("uq_services_tenant_id_id").on(table.tenantId, table.id),
  ]
);

// 8. orders
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    orderNumber: text("order_number").notNull(),
    customerId: uuid("customer_id").notNull(),
    currentStatus: text("current_status").$type<OrderStatus>().notNull().default("diterima"),
    estimatedCompletionAt: timestamp("estimated_completion_at", { withTimezone: true }),
    subtotal: integer("subtotal").notNull().default(0),
    discount: integer("discount").notNull().default(0),
    discountType: text("discount_type").$type<DiscountType>().notNull().default("nominal"),
    discountValue: integer("discount_value").notNull().default(0),
    extraFee: integer("extra_fee").notNull().default(0),
    extraFeeNote: text("extra_fee_note"),
    total: integer("total").notNull().default(0),
    remainingBalance: integer("remaining_balance").notNull().default(0),
    paymentMode: text("payment_mode")
      .$type<OrderPaymentMode>()
      .notNull()
      .default("bayar_saat_ambil"),
    unpaidPickupConfirmed: boolean("unpaid_pickup_confirmed").notNull().default(false),
    unpaidPickupConfirmedBy: uuid("unpaid_pickup_confirmed_by"),
    unpaidPickupConfirmedAt: timestamp("unpaid_pickup_confirmed_at", { withTimezone: true }),
    unpaidPickupReason: text("unpaid_pickup_reason"),
    publicTrackingToken: text("public_tracking_token").notNull().unique(),
    clientUuid: uuid("client_uuid").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_orders_tenant_id").on(table.tenantId),
    unique("uq_orders_tenant_order_number").on(table.tenantId, table.orderNumber),
    unique("uq_orders_tenant_client_uuid").on(table.tenantId, table.clientUuid),
    unique("uq_orders_tenant_id_id").on(table.tenantId, table.id),
  ]
);

// 9. order_items (menyimpan snapshot harga & nama layanan)
export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    serviceNameSnapshot: text("service_name_snapshot").notNull(),
    serviceTypeSnapshot: text("service_type_snapshot").$type<ServiceType>().notNull(),
    unitSnapshot: text("unit_snapshot").notNull(),
    unitPriceSnapshot: integer("unit_price_snapshot").notNull(),
    quantity: numeric("quantity", { precision: 10, scale: 2 }).notNull(),
    subtotal: integer("subtotal").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_order_items_tenant_id").on(table.tenantId),
    index("idx_order_items_tenant_order").on(table.tenantId, table.orderId),
  ]
);

// 10. order_status_history
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    changedBy: uuid("changed_by").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").$type<"online" | "offline">().notNull().default("online"),
    reason: text("reason"),
    clientUuid: uuid("client_uuid"),
    conflictNote: text("conflict_note"),
  },
  (table) => [index("idx_order_status_history_tenant_id").on(table.tenantId)]
);

// 11. payments
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    amount: integer("amount").notNull(),
    method: text("method").$type<PaymentMethod>().notNull(),
    paymentType: text("payment_type").$type<PaymentType>().notNull(),
    recordedBy: uuid("recorded_by").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    clientUuid: uuid("client_uuid"),
    conflictFlag: boolean("conflict_flag").notNull().default(false),
    conflictNote: text("conflict_note"),
  },
  (table) => [
    index("idx_payments_tenant_id").on(table.tenantId),
    unique("uq_payments_tenant_client_uuid").on(table.tenantId, table.clientUuid),
  ]
);

// 12. expenses
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    expenseDate: date("expense_date").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull().default(""),
    amount: integer("amount").notNull(),
    recordedBy: uuid("recorded_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_expenses_tenant_id").on(table.tenantId)]
);

// 13. subscriptions
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    tier: text("tier").$type<"trial" | PlanName>().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    status: text("status").$type<"aktif" | "kedaluwarsa" | "dibatalkan">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_subscriptions_tenant_id").on(table.tenantId),
    unique("uq_subscriptions_tenant_id_id").on(table.tenantId, table.id),
  ]
);

// 14. invoices
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").notNull(),
    invoiceNumber: text("invoice_number").notNull(),
    amount: integer("amount").notNull(),
    manualPaymentMethod: text("manual_payment_method").$type<"transfer" | "qris_statis">().notNull(),
    status: text("status").$type<"menunggu" | "terkonfirmasi" | "lunas">().notNull().default("menunggu"),
    transferProofUrl: text("transfer_proof_url"),
    targetPlan: text("target_plan").$type<"dasar" | "tumbuh" | "pro">(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    confirmedBy: uuid("confirmed_by").references(() => platformAdmins.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_invoices_tenant_id").on(table.tenantId),
    unique("uq_invoices_tenant_number").on(table.tenantId, table.invoiceNumber),
  ]
);

// 15. notification_logs
export const notificationLogs = pgTable(
  "notification_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    templateType: text("template_type")
      .$type<"order_diterima" | "siap_diambil" | "pengingat_belum_lunas">()
      .notNull(),
    channel: text("channel").$type<"whatsapp_klik">().notNull().default("whatsapp_klik"),
    clickedAt: timestamp("clicked_at", { withTimezone: true }).notNull().defaultNow(),
    clickedBy: uuid("clicked_by").notNull(),
  },
  (table) => [index("idx_notification_logs_tenant_id").on(table.tenantId)]
);

// 16. tenant_modules (Addendum v1.1)
export const tenantModules = pgTable(
  "tenant_modules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    module: text("module").$type<ModuleName>().notNull(),
    isActive: boolean("is_active").notNull().default(false),
    availability: text("availability").$type<"tersedia" | "segera">().notNull().default("tersedia"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_tenant_modules_tenant_id").on(table.tenantId),
    unique("uq_tenant_modules_tenant_module").on(table.tenantId, table.module),
  ]
);

// 17. usage_counters (Addendum v1.1)
export const usageCounters = pgTable(
  "usage_counters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    period: varchar("period", { length: 7 }).notNull(),
    ordersCreated: integer("orders_created").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_usage_counters_tenant_id").on(table.tenantId),
    unique("uq_usage_counters_tenant_period").on(table.tenantId, table.period),
  ]
);

// 18. plan_changes (Addendum v1.1)
export const planChanges = pgTable(
  "plan_changes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    fromPlan: text("from_plan"),
    toPlan: text("to_plan").notNull(),
    changeType: text("change_type")
      .$type<
        | "initial_onboarding"
        | "upgrade"
        | "downgrade"
        | "trial_diperpanjang"
        | "pilot_diberi"
        | "pilot_dicabut"
      >()
      .notNull(),
    adminActorId: uuid("admin_actor_id").references(() => platformAdmins.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_plan_changes_tenant_id").on(table.tenantId)]
);

// 19. admin_audit_logs (Addendum v1.1)
export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    adminActorId: uuid("admin_actor_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    targetTenantId: uuid("target_tenant_id").references(() => tenants.id, {
      onDelete: "set null",
    }),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_admin_audit_logs_target_tenant_id").on(table.targetTenantId),
    index("idx_admin_audit_logs_admin_actor_id").on(table.adminActorId),
  ]
);

// 20. order_sequences (Sprint 2 — nomor urut order atomik per tenant per hari)
export const orderSequences = pgTable(
  "order_sequences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    sequenceDate: varchar("sequence_date", { length: 8 }).notNull(),
    lastNumber: integer("last_number").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_order_sequences_tenant_id").on(table.tenantId),
    unique("uq_order_sequences_tenant_date").on(table.tenantId, table.sequenceDate),
  ]
);

export const schema = {
  roles,
  tenants,
  users,
  platformAdmins,
  authSessions,
  customers,
  services,
  orders,
  orderSequences,
  orderItems,
  orderStatusHistory,
  payments,
  expenses,
  subscriptions,
  invoices,
  notificationLogs,
  tenantModules,
  usageCounters,
  planChanges,
  adminAuditLogs,
};
