-- Lease renewals, agreed before the current lease ends and signed in the app. Safe to run more than once.
BEGIN;

-- "upcoming" is an approved renewal that hasn't started yet.
DO $$
DECLARE found TEXT;
BEGIN
  FOR found IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'leases'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%notice_given%'
  LOOP
    EXECUTE format('ALTER TABLE leases DROP CONSTRAINT %I', found);
  END LOOP;
END $$;
ALTER TABLE leases ADD CONSTRAINT leases_status_check
  CHECK (status IN ('draft', 'upcoming', 'active', 'notice_given', 'expired', 'terminated'));

CREATE TABLE IF NOT EXISTS lease_renewals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id VARCHAR NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  new_lease_id VARCHAR REFERENCES leases(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'started', 'rejected', 'cancelled')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  rent_amount NUMERIC(14,2) NOT NULL CHECK (rent_amount > 0),
  rent_frequency TEXT NOT NULL CHECK (rent_frequency IN ('monthly', 'quarterly', 'biannual', 'annual', 'custom')),
  instalments JSONB NOT NULL,
  deposit_amount NUMERIC(14,2) CHECK (deposit_amount >= 0),
  -- The exact agreement people approve and sign. Text, so its fingerprint can't shift.
  document TEXT NOT NULL,
  proposed_by VARCHAR NOT NULL REFERENCES users(id),
  decided_by VARCHAR REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status NOT IN ('approved', 'started') OR new_lease_id IS NOT NULL)
);
-- One renewal at a time for a lease.
CREATE UNIQUE INDEX IF NOT EXISTS lease_renewals_open_uniq ON lease_renewals (lease_id) WHERE status IN ('pending', 'approved', 'started');

CREATE TABLE IF NOT EXISTS lease_signatures (
  renewal_id VARCHAR NOT NULL REFERENCES lease_renewals(id) ON DELETE CASCADE,
  party TEXT NOT NULL CHECK (party IN ('landlord', 'tenant')),
  user_id VARCHAR NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  signed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (renewal_id, party)
);

COMMIT;
