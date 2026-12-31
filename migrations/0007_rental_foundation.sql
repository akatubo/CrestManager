-- Migration: 0007_rental_foundation
-- Idempotent.
--   - rental type per unit, and larger money columns
--   - rent schedules with part-payments
--   - management agreements (fees, who collects)
--   - an append-only ledger, settlements between manager and landlord, fee invoices
--   - landlord approval of expenses and repair costs

BEGIN;

-- numeric(10,2) stops just under 100 million. Widening does not change values.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'numeric' AND numeric_precision = 10 AND numeric_scale = 2
      AND table_name IN ('units', 'leases', 'payments', 'expenses', 'maintenance_requests')
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE NUMERIC(14,2)', c.table_name, c.column_name);
  END LOOP;
END $$;

-- Rental type: copied from the property, except where a tenant is in place.
ALTER TABLE units ADD COLUMN IF NOT EXISTS rental_type TEXT;
UPDATE units u SET rental_type = CASE
    WHEN u.current_tenant_id IS NOT NULL
      OR EXISTS (SELECT 1 FROM leases l WHERE l.unit_id = u.id AND l.status IN ('active', 'notice_given')) THEN 'tenancy'
    WHEN p.property_type = 'shortlet_apartment' THEN 'shortlet'
    WHEN p.property_type = 'hotel' THEN 'hotel'
    ELSE 'tenancy' END
  FROM properties p WHERE p.id = u.property_id AND u.rental_type IS NULL;
ALTER TABLE units ALTER COLUMN rental_type SET DEFAULT 'tenancy';
ALTER TABLE units ALTER COLUMN rental_type SET NOT NULL;

-- Agreements are never edited once confirmed: new terms are a new row, and each
-- lease keeps pointing at the terms it started under.
CREATE TABLE IF NOT EXISTS management_agreements (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  landlord_id VARCHAR NOT NULL REFERENCES users(id),
  manager_id VARCHAR NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'confirmed', 'declined')),
  start_date DATE NOT NULL,
  default_collector TEXT NOT NULL CHECK (default_collector IN ('manager', 'landlord')),
  tenancy_fee_percent NUMERIC(5,2) NOT NULL DEFAULT 5 CHECK (tenancy_fee_percent BETWEEN 0 AND 100),
  tenancy_fee_fixed NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tenancy_fee_fixed >= 0),
  shortlet_fee_percent NUMERIC(5,2) NOT NULL DEFAULT 5 CHECK (shortlet_fee_percent BETWEEN 0 AND 100),
  shortlet_fee_fixed NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (shortlet_fee_fixed >= 0),
  hotel_fee_percent NUMERIC(5,2) NOT NULL DEFAULT 5 CHECK (hotel_fee_percent BETWEEN 0 AND 100),
  hotel_fee_fixed NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (hotel_fee_fixed >= 0),
  notes TEXT,
  proposed_by VARCHAR NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by VARCHAR REFERENCES users(id),
  decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS management_agreements_one_proposal_uniq
  ON management_agreements (landlord_id, manager_id) WHERE status = 'proposed';
CREATE INDEX IF NOT EXISTS management_agreements_pair_idx ON management_agreements (landlord_id, manager_id, start_date);

CREATE TABLE IF NOT EXISTS agreement_collectors (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id VARCHAR NOT NULL REFERENCES management_agreements(id) ON DELETE CASCADE,
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  unit_id VARCHAR REFERENCES units(id),
  collector TEXT NOT NULL CHECK (collector IN ('manager', 'landlord'))
);
CREATE UNIQUE INDEX IF NOT EXISTS agreement_collectors_scope_uniq
  ON agreement_collectors (agreement_id, property_id, COALESCE(unit_id, ''));

ALTER TABLE leases ADD COLUMN IF NOT EXISTS rent_frequency TEXT NOT NULL DEFAULT 'monthly'
  CHECK (rent_frequency IN ('monthly', 'quarterly', 'biannual', 'annual', 'custom'));
ALTER TABLE leases ADD COLUMN IF NOT EXISTS agreement_id VARCHAR REFERENCES management_agreements(id);

CREATE TABLE IF NOT EXISTS rent_instalments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id VARCHAR NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  due_date DATE NOT NULL,
  period_end DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS rent_instalments_sequence_uniq ON rent_instalments (lease_id, sequence);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS instalment_id VARCHAR REFERENCES rent_instalments(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMP;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reversed_by VARCHAR REFERENCES users(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reversal_reason TEXT;
CREATE INDEX IF NOT EXISTS payments_instalment_idx ON payments (instalment_id);

-- One payment per month still holds for leases without a schedule. Scheduled
-- rent can be paid in parts, so it is limited by the instalment amount instead.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = current_schema()
      AND indexname = 'payments_tenant_unit_period_non_failed_uniq' AND indexdef LIKE '%instalment_id IS NULL%'
  ) THEN
    DROP INDEX IF EXISTS payments_tenant_unit_period_non_failed_uniq;
    CREATE UNIQUE INDEX payments_tenant_unit_period_non_failed_uniq
      ON payments (tenant_id, unit_id, period) WHERE status <> 'failed' AND instalment_id IS NULL;
  END IF;
END $$;

-- Existing expenses were already counted, so they start approved. New ones wait.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved'
  CHECK (status IN ('pending', 'approved', 'rejected', 'voided'));
ALTER TABLE expenses ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_from TEXT CHECK (paid_from IN ('manager', 'landlord'));
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS decided_at TIMESTAMP;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS decision_reason TEXT;

ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS approved_cost NUMERIC(14,2);
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS cost_approved_by VARCHAR REFERENCES users(id);
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS cost_approved_at TIMESTAMP;

-- manager_owes is the change in what the manager owes the landlord; negative
-- means the landlord owes the manager more. Reversals repeat an entry negated.
CREATE TABLE IF NOT EXISTS ledger_entries (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  position BIGINT GENERATED ALWAYS AS IDENTITY,
  landlord_id VARCHAR NOT NULL REFERENCES users(id),
  manager_id VARCHAR REFERENCES users(id),
  property_id VARCHAR REFERENCES properties(id),
  unit_id VARCHAR REFERENCES units(id),
  lease_id VARCHAR REFERENCES leases(id),
  instalment_id VARCHAR REFERENCES rent_instalments(id),
  agreement_id VARCHAR REFERENCES management_agreements(id),
  entry_date DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'percent_fee', 'fixed_fee', 'expense', 'settlement')),
  amount NUMERIC(14,2) NOT NULL,
  held_by TEXT CHECK (held_by IN ('manager', 'landlord')),
  manager_owes NUMERIC(14,2) NOT NULL,
  description TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('payment', 'expense', 'settlement')),
  source_id VARCHAR NOT NULL,
  reversal_of VARCHAR UNIQUE REFERENCES ledger_entries(id),
  created_by VARCHAR REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_source_uniq
  ON ledger_entries (kind, source_type, source_id) WHERE reversal_of IS NULL;
CREATE INDEX IF NOT EXISTS ledger_entries_pair_idx ON ledger_entries (landlord_id, manager_id, entry_date);
CREATE INDEX IF NOT EXISTS ledger_entries_instalment_idx ON ledger_entries (instalment_id);

CREATE OR REPLACE FUNCTION ledger_entries_are_permanent() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Ledger entries cannot be changed or deleted; add a reversal instead';
END $$;
DROP TRIGGER IF EXISTS ledger_entries_permanent ON ledger_entries;
CREATE TRIGGER ledger_entries_permanent BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_are_permanent();

CREATE TABLE IF NOT EXISTS settlements (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  landlord_id VARCHAR NOT NULL REFERENCES users(id),
  manager_id VARCHAR NOT NULL REFERENCES users(id),
  paid_by TEXT NOT NULL CHECK (paid_by IN ('manager', 'landlord')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL,
  reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  recorded_by VARCHAR NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by VARCHAR REFERENCES users(id),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS settlements_pair_idx ON settlements (landlord_id, manager_id);

CREATE TABLE IF NOT EXISTS fee_invoices (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  number INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE,
  landlord_id VARCHAR NOT NULL REFERENCES users(id),
  manager_id VARCHAR NOT NULL REFERENCES users(id),
  total NUMERIC(14,2) NOT NULL,
  issued_on DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS fee_invoices_pair_idx ON fee_invoices (landlord_id, manager_id);

-- The primary key is what stops one fee being invoiced twice.
CREATE TABLE IF NOT EXISTS fee_invoice_items (
  ledger_entry_id VARCHAR PRIMARY KEY REFERENCES ledger_entries(id),
  invoice_id VARCHAR NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS fee_invoice_items_invoice_idx ON fee_invoice_items (invoice_id);

-- Copy history into the ledger. Nobody recorded who held this money, so it
-- counts as income and cost but creates no debt between manager and landlord.
INSERT INTO ledger_entries (landlord_id, manager_id, property_id, unit_id, lease_id, entry_date, kind, amount, manager_owes, description, source_type, source_id, created_by)
SELECT p.owner_id, p.manager_id, p.id, u.id, pay.lease_id,
  (COALESCE(pay.verified_at, pay.payment_date) AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date,
  'income', COALESCE(pay.paid_amount, pay.amount), 0, 'Rent ' || pay.period, 'payment', pay.id, pay.verified_by
FROM payments pay JOIN units u ON u.id = pay.unit_id JOIN properties p ON p.id = u.property_id
WHERE pay.status = 'completed' AND NOT pay.is_demo
ON CONFLICT DO NOTHING;

INSERT INTO ledger_entries (landlord_id, manager_id, property_id, unit_id, entry_date, kind, amount, manager_owes, description, source_type, source_id, created_by)
SELECT p.owner_id, p.manager_id, p.id, e.unit_id,
  (e.expense_date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date,
  'expense', e.amount, 0, e.description, 'expense', e.id, e.created_by
FROM expenses e JOIN properties p ON p.id = e.property_id
WHERE e.status = 'approved' AND NOT e.is_demo
ON CONFLICT DO NOTHING;

-- Refuse to finish if the ledger and the existing records disagree.
DO $$
DECLARE paid NUMERIC; spent NUMERIC; ledger_paid NUMERIC; ledger_spent NUMERIC;
BEGIN
  SELECT COALESCE(SUM(COALESCE(paid_amount, amount)), 0) INTO paid FROM payments WHERE status = 'completed' AND NOT is_demo;
  SELECT COALESCE(SUM(amount), 0) INTO spent FROM expenses WHERE status = 'approved' AND NOT is_demo;
  SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'income'), 0), COALESCE(SUM(amount) FILTER (WHERE kind = 'expense'), 0)
    INTO ledger_paid, ledger_spent FROM ledger_entries;
  IF paid <> ledger_paid OR spent <> ledger_spent THEN
    RAISE EXCEPTION 'Ledger check failed: payments % vs %, expenses % vs %', paid, ledger_paid, spent, ledger_spent;
  END IF;
END $$;

COMMIT;
