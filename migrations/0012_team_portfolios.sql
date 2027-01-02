-- Staff logins for a property manager's company: portfolios, permissions, checks on money and an activity log.
-- Safe to run more than once.
BEGIN;

-- Three status lists grow. "checking" waits for the company; "pending" still waits for the landlord.
DO $$
DECLARE target RECORD; found TEXT;
BEGIN
  FOR target IN SELECT * FROM (VALUES
    ('users', 'maintenance_staff', 'users_role_check', 'role IN (''property_manager'', ''tenant'', ''maintenance_staff'', ''landlord'', ''portfolio_staff'')'),
    ('expenses', 'voided', 'expenses_status_check', 'status IN (''checking'', ''pending'', ''approved'', ''rejected'', ''voided'')'),
    ('booking_money', 'reversed', 'booking_money_status_check', 'status IN (''checking'', ''completed'', ''pending'', ''rejected'', ''reversed'')')
  ) AS t(tbl, marker, name, rule)
  LOOP
    FOR found IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = target.tbl::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%' || target.marker || '%'
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target.tbl, found);
    END LOOP;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%s)', target.tbl, target.name, target.rule);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS team_members (
  user_id VARCHAR PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  company_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('portfolio_manager', 'officer', 'viewer')),
  permissions JSONB NOT NULL,
  reports JSONB NOT NULL,
  confirm_limit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (confirm_limit >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS team_members_company_idx ON team_members (company_id);

CREATE TABLE IF NOT EXISTS portfolios (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS portfolios_name_uniq ON portfolios (company_id, lower(name));

CREATE TABLE IF NOT EXISTS portfolio_properties (
  portfolio_id VARCHAR NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  property_id VARCHAR NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  PRIMARY KEY (portfolio_id, property_id)
);

CREATE TABLE IF NOT EXISTS team_assignments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR NOT NULL REFERENCES team_members(user_id) ON DELETE CASCADE,
  portfolio_id VARCHAR REFERENCES portfolios(id) ON DELETE CASCADE,
  property_id VARCHAR REFERENCES properties(id) ON DELETE CASCADE,
  CHECK (num_nonnulls(portfolio_id, property_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS team_assignments_portfolio_uniq ON team_assignments (user_id, portfolio_id) WHERE portfolio_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS team_assignments_property_uniq ON team_assignments (user_id, property_id) WHERE property_id IS NOT NULL;

-- Who may see what. The only definition of a staff member's reach: active staff, and only properties the company still manages.
CREATE OR REPLACE VIEW team_access AS
  SELECT m.user_id, m.company_id, p.id AS property_id
  FROM team_members m JOIN properties p ON p.manager_id = m.company_id
  WHERE m.status = 'active' AND EXISTS (
    SELECT 1 FROM team_assignments a LEFT JOIN portfolio_properties pp ON pp.portfolio_id = a.portfolio_id
    WHERE a.user_id = m.user_id AND (a.property_id = p.id OR pp.property_id = p.id)
  );

CREATE TABLE IF NOT EXISTS property_leads (
  property_id VARCHAR PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  user_id VARCHAR NOT NULL REFERENCES team_members(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS company_settings (
  company_id VARCHAR PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  copy_alerts BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS activity_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id VARCHAR NOT NULL REFERENCES users(id),
  actor_id VARCHAR NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  property_id VARCHAR REFERENCES properties(id),
  action TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS activity_log_company_idx ON activity_log (company_id, id DESC);
CREATE OR REPLACE FUNCTION activity_log_is_permanent() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The activity log cannot be changed or deleted';
END $$;
DROP TRIGGER IF EXISTS activity_log_permanent ON activity_log;
CREATE TRIGGER activity_log_permanent BEFORE UPDATE OR DELETE ON activity_log
  FOR EACH ROW EXECUTE FUNCTION activity_log_is_permanent();

-- entered_by: the staff member who recorded it. checked_by: who let it through for the company.
-- A landlord never sees an expense, refund or kept deposit that hasn't been let through.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS entered_by VARCHAR REFERENCES users(id);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS entered_by VARCHAR REFERENCES users(id);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS checked_by VARCHAR REFERENCES users(id);
ALTER TABLE booking_money ADD COLUMN IF NOT EXISTS entered_by VARCHAR REFERENCES users(id);
ALTER TABLE booking_money ADD COLUMN IF NOT EXISTS checked_by VARCHAR REFERENCES users(id);
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS cost_checking BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS cost_entered_by VARCHAR REFERENCES users(id);

COMMIT;
