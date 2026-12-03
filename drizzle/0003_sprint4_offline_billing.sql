-- Sprint 4: Offline idempotency & conflict tracking, billing invoices, & tenant suspend metadata

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS suspended_reason TEXT,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;

ALTER TABLE order_status_history
  ADD COLUMN IF NOT EXISTS client_uuid UUID,
  ADD COLUMN IF NOT EXISTS conflict_note TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_status_history_tenant_client_uuid
  ON order_status_history (tenant_id, client_uuid)
  WHERE client_uuid IS NOT NULL;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS conflict_flag BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS conflict_note TEXT;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS target_plan TEXT CHECK (target_plan IN ('dasar', 'tumbuh', 'pro')),
  ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES platform_admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notes TEXT;
