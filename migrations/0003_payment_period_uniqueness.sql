-- Migration: 0003_payment_period_uniqueness
-- Prevent concurrent duplicate non-failed payment records for one billing month.
-- This is intentionally strict: if legacy duplicates exist, the migration fails
-- without deleting data so they can be reviewed before retrying.

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS payments_tenant_unit_period_non_failed_uniq
  ON payments (tenant_id, unit_id, period)
  WHERE status <> 'failed';

COMMIT;