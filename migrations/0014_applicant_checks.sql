-- Checks on possible tenants before they get an account, a lease or any rent. Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS tenant_applications (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id VARCHAR NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id VARCHAR NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'changes', 'submitted', 'approved', 'rejected', 'cancelled', 'expired')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  -- What the lease will say once they are approved.
  start_date DATE NOT NULL,
  end_date DATE CHECK (end_date >= start_date),
  rent_amount NUMERIC(14,2) NOT NULL CHECK (rent_amount > 0),
  rent_frequency TEXT NOT NULL CHECK (rent_frequency IN ('monthly', 'quarterly', 'biannual', 'annual', 'custom')),
  instalments JSONB NOT NULL DEFAULT '[]'::jsonb,
  deposit_amount NUMERIC(14,2) CHECK (deposit_amount >= 0),
  -- Raised to stop an old link working. The link itself is never stored.
  link_version INTEGER NOT NULL DEFAULT 1,
  link_expires_at TIMESTAMPTZ NOT NULL,
  reminded_at TIMESTAMPTZ,
  consent_at TIMESTAMPTZ,
  consent_version TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ,
  corrections INTEGER NOT NULL DEFAULT 0,
  request_note TEXT,
  identity_sessions JSONB NOT NULL DEFAULT '[]'::jsonb,
  identity_status TEXT,
  invited_by VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  decided_by VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  decision_reason TEXT,
  override_reason TEXT,
  review_requested_at TIMESTAMPTZ,
  review_message TEXT,
  tenant_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  lease_id VARCHAR REFERENCES leases(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- One person at a time for a unit.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_applications_open_uniq ON tenant_applications (unit_id) WHERE status IN ('invited', 'changes', 'submitted');
CREATE INDEX IF NOT EXISTS tenant_applications_property_idx ON tenant_applications (property_id);

CREATE TABLE IF NOT EXISTS application_files (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id VARCHAR NOT NULL REFERENCES tenant_applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('id_front', 'id_back', 'selfie', 'employment', 'registration', 'bank_statement')),
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS application_files_application_idx ON application_files (application_id);

CREATE TABLE IF NOT EXISTS application_checks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id VARCHAR NOT NULL REFERENCES tenant_applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('identity', 'work', 'guarantor')),
  result TEXT NOT NULL CHECK (result IN ('passed', 'failed', 'review')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  -- Empty when the ID check service gave the result.
  checked_by VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  -- Set when the applicant was asked to change what this was about.
  replaced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS application_checks_application_idx ON application_checks (application_id);

COMMIT;
