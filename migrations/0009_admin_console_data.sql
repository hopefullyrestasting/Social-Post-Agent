-- 0009_admin_console_data.sql
--
-- Admin console data layer: assigned theme, manual billing records, and the
-- per-customer notices channel.
--
-- Additive only. No existing row is rewritten, no column is dropped.
-- Billing is manual entry only: one row per payment received, no gateway and
-- no external calls. The newest period_end for a tenant is its renewal date.

ALTER TABLE activation_keys ADD COLUMN theme_id TEXT;

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_key_id TEXT NOT NULL,
  paid_at INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  tier INTEGER NOT NULL CHECK (tier >= 1),
  period_start INTEGER,
  period_end INTEGER,
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'payhip', 'transfer', 'other')),
  external_ref TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_tenant_paid
  ON payments(tenant_key_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS tenant_notices (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_key_id TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  dismissed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_tenant_notices_tenant_open
  ON tenant_notices(tenant_key_id, created_at DESC);
