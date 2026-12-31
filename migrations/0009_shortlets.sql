-- Shortlets: rates, bookings, booking money, calendar links. Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS shortlet_settings (
  unit_id VARCHAR PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
  weekly_rate NUMERIC(14,2) CHECK (weekly_rate > 0),
  weekend_rate NUMERIC(14,2) CHECK (weekend_rate > 0),
  cleaning_fee NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (cleaning_fee >= 0),
  cleaning_fee_to TEXT NOT NULL DEFAULT 'manager' CHECK (cleaning_fee_to IN ('manager', 'landlord')),
  deposit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  min_nights INTEGER NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 365),
  max_guests INTEGER NOT NULL DEFAULT 2 CHECK (max_guests BETWEEN 1 AND 50),
  check_in_time TEXT NOT NULL DEFAULT '14:00',
  check_out_time TEXT NOT NULL DEFAULT '12:00',
  cleaner_id VARCHAR REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS calendar_feeds (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id VARCHAR NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('airbnb', 'booking_com')),
  import_url TEXT,
  export_token VARCHAR NOT NULL UNIQUE,
  last_tried_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  conflicts JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, source)
);

CREATE TABLE IF NOT EXISTS bookings (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  kind TEXT NOT NULL DEFAULT 'guest' CHECK (kind IN ('guest', 'block')),
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  guest_name TEXT,
  guest_phone TEXT,
  guest_email TEXT,
  guests INTEGER NOT NULL DEFAULT 1 CHECK (guests BETWEEN 1 AND 50),
  source TEXT NOT NULL DEFAULT 'direct' CHECK (source IN ('direct', 'airbnb', 'booking_com', 'other')),
  source_reference TEXT,
  accommodation NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (accommodation >= 0),
  cleaning_fee NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (cleaning_fee >= 0),
  cleaning_fee_to TEXT NOT NULL DEFAULT 'manager' CHECK (cleaning_fee_to IN ('manager', 'landlord')),
  deposit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  notes TEXT,
  agreement_id VARCHAR REFERENCES management_agreements(id),
  feed_id VARCHAR REFERENCES calendar_feeds(id) ON DELETE SET NULL,
  external_uid TEXT,
  cancel_reason TEXT,
  cancelled_by_sync BOOLEAN NOT NULL DEFAULT FALSE,
  created_by VARCHAR REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (check_out > check_in)
);
CREATE INDEX IF NOT EXISTS bookings_unit_idx ON bookings (unit_id, check_in);
CREATE INDEX IF NOT EXISTS bookings_property_idx ON bookings (property_id, check_in);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_feed_uid_uniq ON bookings (feed_id, external_uid);

-- One row per night. The primary key is what makes a double booking impossible.
CREATE TABLE IF NOT EXISTS booking_nights (
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  night DATE NOT NULL,
  booking_id VARCHAR NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  PRIMARY KEY (unit_id, night)
);
CREATE INDEX IF NOT EXISTS booking_nights_booking_idx ON booking_nights (booking_id);

CREATE TABLE IF NOT EXISTS booking_money (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id VARCHAR NOT NULL REFERENCES bookings(id),
  type TEXT NOT NULL CHECK (type IN ('payment', 'refund', 'deposit', 'deposit_return', 'deposit_keep')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'pending', 'rejected', 'reversed')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  -- How a payment or refund splits. Fees are charged on accommodation only.
  accommodation NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (accommodation >= 0),
  cleaning NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (cleaning >= 0),
  held_by TEXT CHECK (held_by IN ('manager', 'landlord')),
  method TEXT CHECK (method IN ('card', 'bank_transfer', 'cash', 'other')),
  reference TEXT,
  paid_on DATE NOT NULL,
  reason TEXT,
  recorded_by VARCHAR NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by VARCHAR REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  decision_reason TEXT
);
CREATE INDEX IF NOT EXISTS booking_money_booking_idx ON booking_money (booking_id);

-- A cleaning job knows which stay it follows.
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS booking_id VARCHAR REFERENCES bookings(id);

ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS booking_id VARCHAR REFERENCES bookings(id);
CREATE INDEX IF NOT EXISTS ledger_entries_booking_idx ON ledger_entries (booking_id);
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_kind_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check
  CHECK (kind IN ('income', 'percent_fee', 'fixed_fee', 'expense', 'settlement', 'cleaning', 'manager_cleaning', 'deposit_kept'));
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_source_type_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_type_check
  CHECK (source_type IN ('payment', 'expense', 'settlement', 'booking'));

COMMIT;
