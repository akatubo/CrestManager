-- Hotels: daily figures from the hotel's own system, and what it pays out. Safe to run more than once.
BEGIN;

-- What each of a hotel's transaction codes means.
CREATE TABLE IF NOT EXISTS hotel_codes (
  property_id VARCHAR NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('room', 'food', 'other', 'tax', 'cash', 'card', 'transfer', 'company', 'other_payment', 'ignore')),
  PRIMARY KEY (property_id, code)
);

-- One row per hotel per day. The primary key stops a day being counted twice.
CREATE TABLE IF NOT EXISTS hotel_days (
  property_id VARCHAR NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  rooms INTEGER NOT NULL CHECK (rooms BETWEEN 1 AND 10000),
  out_of_order INTEGER NOT NULL DEFAULT 0 CHECK (out_of_order BETWEEN 0 AND rooms),
  sold INTEGER NOT NULL CHECK (sold BETWEEN 0 AND rooms),
  room_revenue NUMERIC(14,2) NOT NULL,
  arrivals INTEGER CHECK (arrivals >= 0),
  departures INTEGER CHECK (departures >= 0),
  stayovers INTEGER CHECK (stayovers >= 0),
  no_shows INTEGER CHECK (no_shows >= 0),
  cancellations INTEGER CHECK (cancellations >= 0),
  transactions JSONB,
  ledgers JSONB,
  updated_by VARCHAR REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (property_id, day)
);

CREATE TABLE IF NOT EXISTS hotel_payouts (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  paid_on DATE NOT NULL,
  revenue NUMERIC(14,2) NOT NULL CHECK (revenue > 0),
  deductions NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  deductions_note TEXT,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  held_by TEXT CHECK (held_by IN ('manager', 'landlord')),
  reference TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'reversed')),
  recorded_by VARCHAR NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reversed_by VARCHAR REFERENCES users(id),
  reversed_at TIMESTAMPTZ,
  reversal_reason TEXT,
  CHECK (period_to >= period_from),
  CHECK (amount = revenue - deductions)
);
CREATE INDEX IF NOT EXISTS hotel_payouts_property_idx ON hotel_payouts (property_id, period_from);

ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_source_type_check;
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_source_type_check
  CHECK (source_type IN ('payment', 'expense', 'settlement', 'booking', 'hotel_payout'));

COMMIT;
