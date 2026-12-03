-- Sprint 1 Fondasi — Skema Multi-Tenant SaaS Mall Digital UMKM (Modul Laundry)
-- 13 tabel inti PRD v1.0 + 4 tabel Addendum v1.1 + 2 tabel auth platform terpisah
-- Catatan: gen_random_uuid() merupakan fungsi bawaan inti PostgreSQL 13+ (tanpa ekstensi tambahan).

-- 1. roles (referensi global)
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE CHECK (name IN ('owner', 'kasir', 'staf_produksi', 'admin_platform')),
  description TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. tenants
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  business_whatsapp TEXT NOT NULL,
  business_whatsapp_normalized TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  operating_hours JSONB NOT NULL DEFAULT '{"open":"08:00","close":"20:00","days":["senin","selasa","rabu","kamis","jumat","sabtu"]}'::jsonb,
  qris_static_text TEXT,
  subscription_status TEXT NOT NULL DEFAULT 'trial',
  plan TEXT NOT NULL DEFAULT 'tumbuh' CHECK (plan IN ('gratis', 'dasar', 'tumbuh', 'pro')),
  trial_ends_at TIMESTAMPTZ,
  pilot_flag BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('aktif', 'trial', 'suspend')),
  onboarding_completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenants_status ON tenants (status);
CREATE INDEX IF NOT EXISTS idx_tenants_plan ON tenants (plan);

-- 3. users (pengguna tenant — tenant_id WAJIB NOT NULL)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  login_identifier TEXT NOT NULL UNIQUE,
  whatsapp TEXT,
  email TEXT,
  password_hash TEXT NOT NULL,
  role_id UUID NOT NULL REFERENCES roles(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_users_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_users_tenant_login UNIQUE (tenant_id, login_identifier)
);

CREATE INDEX IF NOT EXISTS idx_users_tenant_id ON users (tenant_id);

-- 4. platform_admins (akun admin_platform terpisah total dari tenant)
CREATE TABLE IF NOT EXISTS platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role_id UUID NOT NULL REFERENCES roles(id),
  platform_role TEXT NOT NULL DEFAULT 'superadmin' CHECK (platform_role IN ('superadmin', 'support')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. auth_sessions (sesi server-side yang bisa dicabut saat logout/expired)
CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  session_type TEXT NOT NULL CHECK (session_type IN ('tenant', 'platform_admin')),
  user_id UUID,
  tenant_id UUID,
  platform_admin_id UUID REFERENCES platform_admins(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_auth_sessions_tenant_user FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_auth_sessions_exclusive CHECK (
    (session_type = 'tenant' AND user_id IS NOT NULL AND tenant_id IS NOT NULL AND platform_admin_id IS NULL)
    OR
    (session_type = 'platform_admin' AND platform_admin_id IS NOT NULL AND user_id IS NULL AND tenant_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_tenant_id ON auth_sessions (tenant_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);

-- 6. customers
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  whatsapp_normalized TEXT NOT NULL,
  short_address TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_customers_tenant_whatsapp UNIQUE (tenant_id, whatsapp_normalized),
  CONSTRAINT uq_customers_tenant_id_id UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_id ON customers (tenant_id);

-- 7. services
CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('kiloan', 'satuan', 'paket')),
  price INTEGER NOT NULL CHECK (price >= 0),
  unit TEXT NOT NULL,
  min_weight_kg NUMERIC(8,2),
  package_contents TEXT,
  standard_duration_hours INTEGER NOT NULL DEFAULT 24 CHECK (standard_duration_hours > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_services_kiloan_min_weight CHECK (
    (type = 'kiloan' AND min_weight_kg IS NOT NULL AND min_weight_kg > 0)
    OR (type <> 'kiloan')
  ),
  CONSTRAINT uq_services_tenant_id_id UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_services_tenant_id ON services (tenant_id);

-- 8. orders
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_number TEXT NOT NULL,
  customer_id UUID NOT NULL,
  current_status TEXT NOT NULL DEFAULT 'diterima' CHECK (
    current_status IN ('diterima', 'dicuci', 'dikeringkan', 'disetrika', 'siap_diambil', 'sudah_diambil', 'dibatalkan')
  ),
  estimated_completion_at TIMESTAMPTZ,
  subtotal INTEGER NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  extra_fee INTEGER NOT NULL DEFAULT 0 CHECK (extra_fee >= 0),
  extra_fee_note TEXT,
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  remaining_balance INTEGER NOT NULL DEFAULT 0 CHECK (remaining_balance >= 0),
  public_tracking_token TEXT NOT NULL UNIQUE,
  client_uuid UUID NOT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_orders_tenant_order_number UNIQUE (tenant_id, order_number),
  CONSTRAINT uq_orders_tenant_client_uuid UNIQUE (tenant_id, client_uuid),
  CONSTRAINT uq_orders_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_orders_tenant_customer FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_orders_tenant_creator FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_orders_tenant_id ON orders (tenant_id);

-- 9. order_items (menyimpan snapshot nama & harga layanan saat order dibuat)
CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  service_id UUID NOT NULL,
  service_name_snapshot TEXT NOT NULL,
  service_type_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL,
  unit_price_snapshot INTEGER NOT NULL CHECK (unit_price_snapshot >= 0),
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_order_items_tenant_order FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_tenant_service FOREIGN KEY (tenant_id, service_id) REFERENCES services(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_order_items_tenant_id ON order_items (tenant_id);
CREATE INDEX IF NOT EXISTS idx_order_items_tenant_order ON order_items (tenant_id, order_id);

-- 10. order_status_history
CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by UUID NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'offline')),
  reason TEXT,
  CONSTRAINT fk_order_status_history_tenant_order FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_order_status_history_tenant_user FOREIGN KEY (tenant_id, changed_by) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_tenant_id ON order_status_history (tenant_id);

-- 11. payments
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('tunai', 'transfer', 'qris_statis')),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('dp', 'pelunasan', 'penuh')),
  recorded_by UUID NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  client_uuid UUID,
  CONSTRAINT uq_payments_tenant_client_uuid UNIQUE (tenant_id, client_uuid),
  CONSTRAINT fk_payments_tenant_order FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_payments_tenant_user FOREIGN KEY (tenant_id, recorded_by) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_id ON payments (tenant_id);

-- 12. expenses
CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  expense_date DATE NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL CHECK (amount > 0),
  recorded_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_expenses_tenant_user FOREIGN KEY (tenant_id, recorded_by) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_expenses_tenant_id ON expenses (tenant_id);

-- 13. subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('trial', 'gratis', 'dasar', 'tumbuh', 'pro')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('aktif', 'kedaluwarsa', 'dibatalkan')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_subscriptions_tenant_id_id UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_id ON subscriptions (tenant_id);

-- 14. invoices
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL,
  invoice_number TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  manual_payment_method TEXT NOT NULL CHECK (manual_payment_method IN ('transfer', 'qris_statis')),
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'terkonfirmasi', 'lunas')),
  transfer_proof_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_invoices_tenant_number UNIQUE (tenant_id, invoice_number),
  CONSTRAINT fk_invoices_tenant_sub FOREIGN KEY (tenant_id, subscription_id) REFERENCES subscriptions(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_id ON invoices (tenant_id);

-- 15. notification_logs (MVP hanya mencatat klik WhatsApp, bukan kirim otomatis)
CREATE TABLE IF NOT EXISTS notification_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  template_type TEXT NOT NULL CHECK (template_type IN ('order_diterima', 'siap_diambil', 'pengingat_belum_lunas')),
  channel TEXT NOT NULL DEFAULT 'whatsapp_klik' CHECK (channel = 'whatsapp_klik'),
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  clicked_by UUID NOT NULL,
  CONSTRAINT fk_notification_logs_tenant_order FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_logs_tenant_customer FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_notification_logs_tenant_user FOREIGN KEY (tenant_id, clicked_by) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_tenant_id ON notification_logs (tenant_id);

-- =====================================================================
-- TABEL TAMBAHAN ADDENDUM PRD v1.1
-- =====================================================================

-- 16. tenant_modules
CREATE TABLE IF NOT EXISTS tenant_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  module TEXT NOT NULL CHECK (module IN ('laundry', 'kelontong', 'bucket')),
  is_active BOOLEAN NOT NULL DEFAULT false,
  availability TEXT NOT NULL DEFAULT 'tersedia' CHECK (availability IN ('tersedia', 'segera')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tenant_modules_tenant_module UNIQUE (tenant_id, module),
  CONSTRAINT chk_tenant_modules_gate CHECK (NOT (module IN ('kelontong', 'bucket') AND is_active = true))
);

CREATE INDEX IF NOT EXISTS idx_tenant_modules_tenant_id ON tenant_modules (tenant_id);

-- 17. usage_counters
CREATE TABLE IF NOT EXISTS usage_counters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period VARCHAR(7) NOT NULL CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  orders_created INTEGER NOT NULL DEFAULT 0 CHECK (orders_created >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_usage_counters_tenant_period UNIQUE (tenant_id, period)
);

CREATE INDEX IF NOT EXISTS idx_usage_counters_tenant_id ON usage_counters (tenant_id);

-- 18. plan_changes
CREATE TABLE IF NOT EXISTS plan_changes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  from_plan TEXT,
  to_plan TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (
    change_type IN ('initial_onboarding', 'upgrade', 'downgrade', 'trial_diperpanjang', 'pilot_diberi', 'pilot_dicabut')
  ),
  admin_actor_id UUID REFERENCES platform_admins(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plan_changes_tenant_id ON plan_changes (tenant_id);

-- 19. admin_audit_logs (log permanen semua aksi admin platform)
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_actor_id UUID NOT NULL REFERENCES platform_admins(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  target_tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_tenant_id ON admin_audit_logs (target_tenant_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_actor_id ON admin_audit_logs (admin_actor_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON admin_audit_logs (created_at DESC);

-- Seed referensi role global (idempotent)
INSERT INTO roles (name, description, permissions)
VALUES
  ('owner', 'Pemilik outlet laundry: akses penuh operasional, layanan/harga, laporan keuangan, dan kelola staf.', '{"orders":true,"status":true,"payments":true,"expenses":true,"services_write":true,"reports":true,"users":true}'::jsonb),
  ('kasir', 'Kasir meja depan: buat/ubah order, ubah status, catat pembayaran, lihat ringkasan order saja.', '{"orders":true,"status":true,"payments":true,"expenses":false,"services_write":false,"reports":"order_summary_only","users":false}'::jsonb),
  ('staf_produksi', 'Staf produksi: hanya ubah status cucian. Dilarang mengakses data keuangan, pembayaran, pengeluaran, dan pengaturan harga.', '{"orders":false,"status":true,"payments":false,"expenses":false,"services_write":false,"reports":false,"users":false}'::jsonb),
  ('admin_platform', 'Admin platform (Superadmin/Support): terpisah dari tenant, mengelola siklus hidup tenant tanpa mengubah data operasional.', '{"platform_admin":true,"tenant_operational_write":false}'::jsonb)
ON CONFLICT (name) DO NOTHING;

-- Tabel tracking migrasi
CREATE TABLE IF NOT EXISTS _schema_migrations (
  filename TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
