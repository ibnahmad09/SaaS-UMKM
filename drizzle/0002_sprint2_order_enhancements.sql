-- Sprint 2 Order — Penambahan kolom order (diskon nominal/persen, konfirmasi ambil belum lunas, pola bayar)
-- serta tabel urutan nomor order atomik per tenant.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS discount_type TEXT NOT NULL DEFAULT 'nominal' CHECK (discount_type IN ('nominal', 'persen')),
  ADD COLUMN IF NOT EXISTS discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  ADD COLUMN IF NOT EXISTS payment_mode TEXT NOT NULL DEFAULT 'bayar_saat_ambil' CHECK (payment_mode IN ('dp', 'lunas', 'bayar_saat_ambil')),
  ADD COLUMN IF NOT EXISTS unpaid_pickup_confirmed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS unpaid_pickup_confirmed_by UUID,
  ADD COLUMN IF NOT EXISTS unpaid_pickup_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS unpaid_pickup_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_orders_tenant_unpaid_confirmer'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT fk_orders_tenant_unpaid_confirmer
      FOREIGN KEY (tenant_id, unpaid_pickup_confirmed_by)
      REFERENCES users(tenant_id, id) ON DELETE RESTRICT;
  END IF;
END $$;

-- Tabel urutan nomor order per tenant per hari agar dua tenant dapat memiliki nomor urut sama tanpa tabrakan
CREATE TABLE IF NOT EXISTS order_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sequence_date VARCHAR(8) NOT NULL CHECK (sequence_date ~ '^[0-9]{8}$'),
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_order_sequences_tenant_date UNIQUE (tenant_id, sequence_date)
);

CREATE INDEX IF NOT EXISTS idx_order_sequences_tenant_id ON order_sequences (tenant_id);
