-- Migration: 0001_lease_lifecycle_expenses_maintenance_extensions
-- Idempotent — safe to run more than once (uses IF NOT EXISTS / IF EXISTS guards).
-- Do NOT execute at startup. Apply manually or via the publish flow.
--
-- Changes:
--   - leases table (auditable lease lifecycle)
--   - expenses table (operating/maintenance expense records)
--   - maintenance_requests: scheduling, startedAt, cost, completion columns
--   - maintenance_requests: safe extension of status CHECK to include 'scheduled'/'completed'
--   - payments: ledger metadata columns
--   - properties: description, updated_at columns

BEGIN;

-- ============================================================
-- 1. LEASES TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS leases (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  tenant_id VARCHAR NOT NULL REFERENCES users(id),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  start_date TIMESTAMP NOT NULL,
  end_date TIMESTAMP,
  rent_amount DECIMAL(10, 2) NOT NULL,
  deposit_amount DECIMAL(10, 2),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'notice_given', 'expired', 'terminated')),
  signed_at TIMESTAMP,
  notice_given_at TIMESTAMP,
  terminated_at TIMESTAMP,
  termination_reason TEXT,
  renewal_of_lease_id VARCHAR,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP,
  created_by VARCHAR REFERENCES users(id)
);

-- ============================================================
-- 2. MAINTENANCE REQUESTS — new columns (must precede expenses
--    because expenses has a FK to maintenance_requests)
-- ============================================================

-- Scheduling
ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS scheduled_date TIMESTAMP;

ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS scheduled_end_date TIMESTAMP;

-- Work lifecycle timestamps
ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMP;

-- Cost
ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS estimated_cost DECIMAL(10, 2);

ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS actual_cost DECIMAL(10, 2);

-- Completion
ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP;

ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS completion_notes TEXT;

-- Audit
ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;

ALTER TABLE maintenance_requests
  ADD COLUMN IF NOT EXISTS updated_by VARCHAR REFERENCES users(id);

-- ============================================================
-- 3. Safely extend status CHECK constraint on maintenance_requests
--    to include 'scheduled' and 'completed'.
--
--    The original schema created the column with an inline
--    text CHECK such as:
--      status TEXT NOT NULL DEFAULT 'open'
--        CHECK (status IN ('open','in_progress','closed'))
--    PostgreSQL named the constraint automatically.
--
--    Strategy:
--      a) Find the constraint name from pg_constraint.
--      b) Drop it if it doesn't already include the new values.
--      c) Re-add a new CHECK that includes all values.
--
--    This block is idempotent: if the constraint already covers
--    all five values (or no CHECK exists), it's a no-op.
-- ============================================================
DO $$
DECLARE
  v_con_name TEXT;
  v_con_def  TEXT;
BEGIN
  -- Find any CHECK constraint on maintenance_requests.status
  SELECT c.conname, pg_get_constraintdef(c.oid)
    INTO v_con_name, v_con_def
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
   WHERE t.relname = 'maintenance_requests'
     AND n.nspname = current_schema()
     AND c.contype = 'c'
     AND a.attname = 'status'
   LIMIT 1;

  IF v_con_name IS NOT NULL THEN
    -- If the existing constraint doesn't already cover 'scheduled' and 'completed', replace it
    IF v_con_def NOT LIKE '%scheduled%' OR v_con_def NOT LIKE '%completed%' THEN
      EXECUTE 'ALTER TABLE maintenance_requests DROP CONSTRAINT ' || quote_ident(v_con_name);
      ALTER TABLE maintenance_requests
        ADD CONSTRAINT maintenance_requests_status_check
          CHECK (status IN ('open','in_progress','scheduled','completed','closed'));
    END IF;
  ELSE
    -- No CHECK found — the column is plain TEXT; nothing to do
    NULL;
  END IF;
END
$$;

-- ============================================================
-- 4. EXPENSES TABLE (after maintenance_requests so FK resolves)
-- ============================================================
CREATE TABLE IF NOT EXISTS expenses (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  unit_id VARCHAR REFERENCES units(id),
  category TEXT NOT NULL
    CHECK (category IN ('operating', 'maintenance', 'utility', 'insurance', 'tax', 'management_fee', 'other')),
  description TEXT NOT NULL,
  amount DECIMAL(10, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  expense_date TIMESTAMP NOT NULL,
  period TEXT,
  vendor TEXT,
  invoice_ref TEXT,
  receipt_url TEXT,
  paid_by VARCHAR REFERENCES users(id),
  approved_by VARCHAR REFERENCES users(id),
  maintenance_request_id VARCHAR REFERENCES maintenance_requests(id),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_by VARCHAR REFERENCES users(id)
);

-- ============================================================
-- 5. PAYMENTS — ledger metadata columns
-- ============================================================
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS lease_id VARCHAR REFERENCES leases(id);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS due_date TIMESTAMP;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS paid_amount DECIMAL(10, 2);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS balance_before DECIMAL(10, 2);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS balance_after DECIMAL(10, 2);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS recorded_by VARCHAR REFERENCES users(id);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS verified_by VARCHAR REFERENCES users(id);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;

-- ============================================================
-- 6. PROPERTIES — description + updated_at
-- ============================================================
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS description TEXT;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;

-- ============================================================
-- 7. Safe partial unique index — at most one non-terminal
--    (active/notice_given) lease per unit.
--
--    Guarded: the index is only created when the existing data
--    does NOT already contain a duplicate, so applying this
--    migration can never fail on legacy data or destroy rows.
--    If duplicates exist, a NOTICE is raised and the index is
--    skipped — clean up the data, then re-run to enforce it.
--    Idempotent: skips creation if the index already exists.
-- ============================================================
DO $$
DECLARE
  v_dupes INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relname = 'leases_unit_active_notice_uniq'
       AND n.nspname = current_schema()
  ) THEN
    RAISE NOTICE 'Index leases_unit_active_notice_uniq already exists — skipping.';
  ELSE
    SELECT COUNT(*) INTO v_dupes
      FROM (
        SELECT unit_id
          FROM leases
         WHERE status IN ('active', 'notice_given')
         GROUP BY unit_id
        HAVING COUNT(*) > 1
      ) d;

    IF v_dupes > 0 THEN
      RAISE NOTICE 'Found % unit(s) with multiple active/notice leases — skipping unique index creation. Resolve duplicates then re-run.', v_dupes;
    ELSE
      CREATE UNIQUE INDEX leases_unit_active_notice_uniq
        ON leases (unit_id)
        WHERE status IN ('active', 'notice_given');
    END IF;
  END IF;
END
$$;

COMMIT;
