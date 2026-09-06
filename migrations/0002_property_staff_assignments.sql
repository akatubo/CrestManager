-- Migration: 0002_property_staff_assignments
-- Idempotent — safe to run more than once (uses IF NOT EXISTS / ON CONFLICT guards).
-- Do NOT execute at startup. Apply manually or via the publish flow.
--
-- Changes:
--   - property_staff_assignments table (property ↔ maintenance-staff roster)
--   - unique index on (property_id, staff_id)
--   - backfill associations from every existing maintenance_requests row that
--     has assigned_to set, preserving existing rows and staying idempotent.

BEGIN;

-- ============================================================
-- 1. PROPERTY_STAFF_ASSIGNMENTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS property_staff_assignments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  staff_id VARCHAR NOT NULL REFERENCES users(id),
  assigned_by VARCHAR REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Enforce one row per (property, staff) pair. Created separately with
-- IF NOT EXISTS so re-running the migration is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS property_staff_assignments_property_staff_uniq
  ON property_staff_assignments (property_id, staff_id);

-- ============================================================
-- 2. BACKFILL from existing maintenance_requests.assigned_to
--    - Only rows where assigned_to IS NOT NULL.
--    - Only where the assignee is actually a maintenance_staff user
--      (guards against stale/invalid references).
--    - ON CONFLICT DO NOTHING keeps this idempotent and preserves any
--      associations that already exist.
--    - assigned_by is left NULL for backfilled rows (unknown historically).
-- ============================================================
INSERT INTO property_staff_assignments (property_id, staff_id, assigned_by)
SELECT DISTINCT mr.property_id, mr.assigned_to, NULL
  FROM maintenance_requests mr
  JOIN users u ON u.id = mr.assigned_to
 WHERE mr.assigned_to IS NOT NULL
   AND u.role = 'maintenance_staff'
ON CONFLICT (property_id, staff_id) DO NOTHING;

COMMIT;
