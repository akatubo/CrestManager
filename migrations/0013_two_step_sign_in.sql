-- Two-step sign-in with an authenticator app.
-- Safe to run more than once.
CREATE TABLE IF NOT EXISTS two_factor (
  user_id VARCHAR PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  confirmed_at TIMESTAMPTZ,
  last_step INTEGER NOT NULL DEFAULT 0,
  recovery_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
