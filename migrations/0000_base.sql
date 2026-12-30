-- Migration: 0000_base
-- Original tables, so an empty database can be built from migrations alone.
-- Idempotent: does nothing on a database that already has them.

BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('property_manager', 'tenant', 'maintenance_staff', 'landlord')),
  password TEXT NOT NULL,
  profile_photo_url TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_login TIMESTAMP
);

CREATE TABLE IF NOT EXISTS properties (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  property_type TEXT NOT NULL DEFAULT 'tenancy_house'
    CHECK (property_type IN ('tenancy_house', 'shortlet_apartment', 'hotel')),
  address TEXT NOT NULL,
  region TEXT NOT NULL,
  location JSONB,
  owner_id VARCHAR NOT NULL REFERENCES users(id),
  manager_id VARCHAR REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'under_maintenance')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS units (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  unit_number TEXT NOT NULL,
  floor TEXT,
  type TEXT NOT NULL CHECK (type IN ('apartment', 'room', 'house')),
  status TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('occupied', 'vacant', 'reserved')),
  current_tenant_id VARCHAR REFERENCES users(id),
  rent_amount DECIMAL(10, 2) NOT NULL,
  lease_start TIMESTAMP,
  lease_end TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL REFERENCES users(id),
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  amount DECIMAL(10, 2) NOT NULL,
  payment_date TIMESTAMP NOT NULL DEFAULT NOW(),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'bank_transfer', 'cash', 'other')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
  reference TEXT,
  period TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS maintenance_requests (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  property_id VARCHAR NOT NULL REFERENCES properties(id),
  requested_by VARCHAR NOT NULL REFERENCES users(id),
  assigned_to VARCHAR REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  photos JSONB,
  location TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tenancy (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id VARCHAR NOT NULL REFERENCES units(id),
  tenant_id VARCHAR NOT NULL REFERENCES users(id),
  start_date TIMESTAMP NOT NULL,
  end_date TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'notice_given'))
);

CREATE TABLE IF NOT EXISTS messages (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id VARCHAR NOT NULL REFERENCES users(id),
  receiver_id VARCHAR NOT NULL REFERENCES users(id),
  subject TEXT,
  content TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  related_id VARCHAR,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

COMMIT;
